import { hash, check } from "./quotes.js";
const env = process.env;
function config(order = false) {
  const { WA_VERSION: v, WA_PHONE_ID: id, WA_TOKEN: token, WA_TO: to } = env;
  const name = order ? env.WA_ORDER_TEMPLATE : env.WA_TEMPLATE;
  check(
    /^v\d+\.\d+$/.test(v || "") &&
      /^\d+$/.test(id || "") &&
      token &&
      /^[1-9]\d{9,14}$/.test(to || "") &&
      /^[a-z0-9_]+$/.test(name || ""),
    503,
  );
  return {
    url: "https://graph.facebook.com/" + v + "/" + id,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    to,
    name,
  };
}
export async function probe() {
  const { url, headers, to } = config();
  const res = await fetch(url + "?fields=display_phone_number", {
    headers,
    signal: AbortSignal.timeout(6000),
  });
  check(res.ok, 502);
  const number = (await res.json()).display_phone_number?.replace(/\D/g, "");
  check(number && number !== to, 409);
}
export function parameters(q, id) {
  const money = (n) =>
    n
      ? Number(n).toLocaleString("pt-BR", {
          style: "currency",
          currency: "BRL",
        })
      : "A combinar";
  const clean = (text, size) => {
    const chars = Array.from(String(text).replace(/\s+/g, " ").trim());
    return chars.length > size
      ? chars.slice(0, size - 1).join("") + "…"
      : chars.join("") || "—";
  };
  return [
    id,
    q.created_at
      .toDate()
      .toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
    clean(q.client_name, 90),
    clean(q.client_whatsapp || "Não informado", 25),
    clean(q.product_name, 110),
    clean(q.product_variation_name || q.variation_value || "Sem variação", 80),
    String(q.quantity),
    money(q.unit_value),
    money(q.total_value),
    clean(q.notes || "Sem observações", 375),
  ].map((text) => ({ type: "text", text }));
}
export async function send(q, id, order = false) {
  let settings;
  try {
    settings = config(order);
  } catch {
    return "configuration";
  }
  const { url, headers, to, name } = settings;
  const body = JSON.stringify({
    biz_opaque_callback_data: id,
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name,
      language: { code: "pt_BR" },
      components: [{ type: "body", parameters: parameters(q, id) }],
    },
  });
  try {
    const r = await fetch(url + "/messages", {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    const data = await r.json();
    if (r.ok && data.messages?.[0]?.id) return "accepted";
    if (!data.error) return "unknown";
    if (
      r.status === 429 ||
      data.error.is_transient === true ||
      [130429, 131056, 131016].includes(data.error.code)
    )
      return "retry";
    return r.status >= 500 ? "unknown" : "rejected";
  } catch {
    return "unknown";
  }
}
export async function deliver(db, id, transport = send) {
  const ref = db.collection("nm_notifications").doc(id);
  const job = await db.runTransaction(async (tx) => {
    const j = (await tx.get(ref)).data();
    const order = j?.kind === "order";
    const sign = (attempt, next) =>
      hash([...(order ? ["order"] : []), id, j.created, attempt, next]);
    if (
      !j ||
      j.state !== "pending" ||
      j.next > Date.now() ||
      j.signature !== sign(j.attempt, j.next)
    )
      return;
    const quote = (
      await tx.get(db.collection(order ? "orders" : "quotes").doc(id))
    ).data();
    if (
      !quote ||
      (order
        ? quote.order_status === "cancelado"
        : quote.status !== "aberto") ||
      Date.now() - j.created > 93600000
    ) {
      tx.update(ref, { state: "expired", next: null });
      return;
    }
    tx.update(ref, { state: "sending", next: null, started: Date.now() });
    return { ...j, quote, order, sign };
  });
  if (!job) return;
  const state = await transport(job.quote, id, job.order);
  const attempt = job.attempt + 1;
  if (state === "retry" && attempt < 5) {
    const next = Date.now() + [60000, 300000, 1800000, 7200000][attempt - 1];
    await ref.update({
      state: "pending",
      attempt,
      next,
      signature: job.sign(attempt, next),
    });
  } else {
    await ref.update({
      state: state === "retry" ? "exhausted" : state,
      attempt,
      finished: Date.now(),
    });
    if (state !== "accepted") console.error("NM WhatsApp", id, state);
  }
}

export async function drain(db, limit = 5) {
  const jobs = await db
    .collection("nm_notifications")
    .where("next", ">=", 0)
    .where("next", "<=", Date.now())
    .limit(limit)
    .get();
  await Promise.all(jobs.docs.map((doc) => deliver(db, doc.id)));
  return jobs.size;
}
