import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { save, normalize, records } from "../server/quotes.js";
import { send, parameters, deliver } from "../server/meta.js";
process.env.QUEUE_SECRET = "x".repeat(32);
process.env.WA_ENABLED = "true";
const body = {
  name: "Cliente",
  whatsapp: "11000000000",
  quantity: 2,
  description: "Teste",
  key: randomUUID(),
};
function fake() {
  const rows = new Map();
  const merge = (key, fields) => rows.set(key, { ...rows.get(key), ...fields });
  let lock = Promise.resolve();
  const db = {
    collection: (name) => ({
      doc: (id = randomUUID()) => {
        const key = name + "/" + id;
        return { id, key, update: (v) => merge(key, v) };
      },
    }),
    runTransaction: (fn) => {
      const p = lock.then(() =>
        fn({
          get: (r) => ({ data: () => rows.get(r.key) }),
          set: (r, v) => rows.set(r.key, v),
          create: (r, v) => {
            assert(!rows.has(r.key));
            rows.set(r.key, v);
          },
          update: (r, v) => merge(r.key, v),
        }),
      );
      lock = p.catch(() => {});
      return p;
    },
  };
  return { db, rows };
}
test("preço do catálogo e dez campos", () => {
  const { quote } = records(
    normalize({
      ...body,
      page: true,
      product: "abc",
      variation: "Azul",
      price: 1,
    }),
    {
      name: "Agenda",
      price: 20,
      has_variations: true,
      variations: [{ name: "Azul", price: 25 }],
    },
    "id",
    { toDate: () => new Date() },
  );
  assert.equal(quote.total_value, 50);
  const fields = parameters(quote, "123");
  assert.equal(fields.length, 10);
  assert.equal(fields[5].text, "Azul");
  assert.match(fields[9].text, /Teste/);
});
test("bloqueia dados inválidos e produto indisponível", () => {
  for (const bad of [
    { quantity: -1 },
    { whatsapp: "123" },
    { description: "" },
    { product: "../abc" },
  ])
    assert.throws(() => normalize({ ...body, ...bad }));
  assert.throws(() =>
    records(normalize({ ...body, product: "x" }), { available: false }),
  );
});
test("requisições simultâneas e reenvio geram só um registro por coleção e um envio", async () => {
  const { db, rows } = fake();
  const id = await save(db, body, "ip");
  assert.equal(await save(db, body, "ip"), id);
  assert.equal(await save(db, { ...body, key: randomUUID() }, "ip"), id);
  for (const name of ["clients", "quotes", "nm_notifications"])
    assert.equal(
      [...rows.keys()].filter((k) => k.startsWith(name + "/")).length,
      1,
    );
  let count = 0;
  const run = () =>
    deliver(db, id, () => {
      count++;
      return "accepted";
    });
  await Promise.all([run(), run()]);
  await run();
  assert.equal(count, 1);
});
test("limite por telefone", async () => {
  const { db } = fake();
  const request = (i) =>
    save(db, { ...body, description: String(i), key: randomUUID() }, "ip");
  for (let i = 0; i < 4; i++) await request(i);
  await assert.rejects(request(5), { http: 429 });
});
test("sem fila antiga, falha ambígua não dispara novamente, recusa transitória espera", async () => {
  for (const state of ["unknown", "retry"]) {
    const { db, rows } = fake();
    const id = await save(db, body, "ip");
    let calls = 0;
    for (const key of ["antigo", id, id])
      await deliver(db, key, () => {
        calls++;
        return state;
      });
    assert.equal(calls, 1);
    const job = rows.get("nm_notifications/" + id);
    assert.equal(job.state, state === "retry" ? "pending" : "unknown");
    if (state === "retry") assert(job.next > Date.now());
  }
});
test("Meta simulada com destino fixo", async (t) => {
  Object.assign(process.env, {
    WA_VERSION: "v1.0",
    WA_PHONE_ID: "1",
    WA_TOKEN: "fake",
    WA_TO: "5511000000000",
    WA_TEMPLATE: "teste",
  });
  const { quote } = records(normalize(body), null, "id", {
    toDate: () => new Date(),
  });
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ messages: [{ id: "ok" }] }),
  );
  assert.equal(await send(quote, "id"), "accepted");
  assert.equal(
    JSON.parse(mock.mock.calls[0].arguments[1].body).to,
    process.env.WA_TO,
  );
  mock.mock.mockImplementation(async () =>
    Response.json({ error: {} }, { status: 429 }),
  );
  assert.equal(await send(quote, "id"), "retry");
  mock.mock.mockImplementation(async () => {
    throw Error();
  });
  assert.equal(await send(quote, "id"), "unknown");
});
import { verify, receipt } from "../server/status.js";
import { createHmac } from "node:crypto";
import { Buffer } from "node:buffer";
test("webhook verifica assinatura e preserva entrega confirmada", async () => {
  const payload = Buffer.from("{}");
  const sig =
    "sha256=" + createHmac("sha256", "mock").update(payload).digest("hex");
  assert.throws(() => verify(payload, sig, "outro"), { http: 403 });
  assert.deepEqual(verify(payload, sig, "mock"), {});
  const { db, rows } = fake();
  const id = "a".repeat(20);
  const key = "nm_notifications/" + id;
  rows.set(key, { state: "accepted" });
  for (const status of ["delivered", "failed"])
    await receipt(db, { biz_opaque_callback_data: id, status });
  assert.equal(rows.get(key).delivery, "delivered");
});
test("desativado salva o orçamento sem criar envio futuro", async () => {
  process.env.WA_ENABLED = "false";
  try {
    const { db, rows } = fake();
    const id = await save(db, body, "ip");
    assert(rows.has("quotes/" + id));
    assert(!rows.has("nm_notifications/" + id));
  } finally {
    process.env.WA_ENABLED = "true";
  }
});
import { saveOrder } from "../server/orders.js";
test("pedido manual com variação e preço do painel usa o modelo de pedido apenas uma vez", async (t) => {
  process.env.WA_ORDER_TEMPLATE = "nm_novo_pedido";
  const { db, rows } = fake();
  const payload = {
    key: randomUUID(),
    order: {
      client_name: "Exemplo",
      product_name: "Agenda",
      variation_value: "Azul",
      quantity: 2,
      unit_value: 15,
      internal_notes: "privado",
    },
  };
  const id = await saveOrder(db, payload);
  assert.equal(await saveOrder(db, payload), id);
  const order = rows.get("orders/" + id);
  assert.equal(order.total_value, 30);
  order.created_at = { toDate: () => new Date() };
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ messages: [{ id: "simulado" }] }),
  );
  await deliver(db, id);
  await deliver(db, id);
  assert.equal(mock.mock.calls.length, 1);
  const data = JSON.parse(mock.mock.calls[0].arguments[1].body);
  assert.equal(data.template.name, "nm_novo_pedido");
  assert.equal(data.template.components[0].parameters[5].text, "Azul");
  assert(!JSON.stringify(data).includes("privado"));
});
test("converter orçamento uma vez preserva valores e cria uma produção e uma notificação de pedido", async () => {
  process.env.WA_ORDER_TEMPLATE = "nm_novo_pedido";
  const { db, rows } = fake();
  rows.set("quotes/abc", {
    client_name: "Exemplo",
    product_name: "Agenda",
    quantity: 2,
    unit_value: 12,
    total_value: 20,
  });
  const [a, b] = await Promise.all([
    saveOrder(db, { quoteId: "abc" }),
    saveOrder(db, { quoteId: "abc" }),
  ]);
  assert.equal(a, b);
  assert.equal(rows.get("orders/" + a).total_value, 20);
  assert.equal(rows.get("quotes/abc").order_id, a);
  for (const name of ["production", "orders", "nm_notifications"])
    assert.equal(
      [...rows.keys()].filter((k) => k.startsWith(name + "/")).length,
      1,
    );
  assert.equal(rows.get("nm_notifications/" + a).kind, "order");
});
test("pedidos cancelados ou sem assinatura de pedido não são enviados", async () => {
  process.env.WA_ORDER_TEMPLATE = "nm_novo_pedido";
  const { db, rows } = fake();
  const id = await saveOrder(db, {
    key: randomUUID(),
    order: {
      client_name: "Exemplo",
      product_name: "Agenda",
      unit_value: 12,
      quantity: 1,
      order_status: "cancelado",
    },
  });
  await deliver(db, id, () => assert.fail());
  assert.equal(rows.get("nm_notifications/" + id).state, "expired");
  const quoteId = await save(db, body, "ip");
  rows.get("nm_notifications/" + quoteId).kind = "order";
  await deliver(db, quoteId, () => assert.fail());
});
