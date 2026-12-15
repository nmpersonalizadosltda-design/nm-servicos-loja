import { createHmac } from "node:crypto";
export function check(ok, status = 400) {
  if (!ok) throw Object.assign(new Error("request"), { http: status });
}
export function hash(data) {
  const secret = process.env.QUEUE_SECRET;
  check(secret?.length >= 32, 503);
  return createHmac("sha256", secret)
    .update(JSON.stringify(data))
    .digest("hex");
}
export function normalize(data) {
  check(data && typeof data === "object");
  function field(key, max, required = false) {
    const value = data[key] ?? "";
    check(
      typeof value === "string" &&
        value.length <= max &&
        (!required || value.trim()),
    );
    return value.trim();
  }
  const whatsapp = field("whatsapp", 25, true);
  check(
    /^[+()\d .-]+$/.test(whatsapp) &&
      /^(55)?\d{10,11}$/.test(whatsapp.replace(/\D/g, "")),
  );
  const quantity = Number(data.quantity);
  check(Number.isInteger(quantity) && quantity > 0 && quantity <= 100000);
  const product = field("product", 150);
  check(!product || /^[\w-]+$/.test(product));
  const page = data.page === true;
  check(!page || product);
  return {
    name: field("name", 120, true),
    whatsapp,
    email: field("email", 254),
    instagram: field("instagram", 120),
    address: field("address", 500),
    notes: field("description", 3000, true),
    product,
    variation: field("variation", 200),
    quantity,
    page,
  };
}
export function records(input, p, id, now) {
  const { product, variation, quantity, page, ...details } = input;
  check(!product || (p && p.available !== false));
  const options = (p?.variations || [])
    .map((v, i) => ({
      name: String(
        v.name || v.option || v.label || v.title || "Opção " + (i + 1),
      ).trim(),
      price: Number(v.price || v.value || p.price || 0),
    }))
    .filter((v) => v.name);
  const selected = options.find((v) => v.name === variation);
  check(variation ? selected : !options.length);
  const label = selected
    ? p.variation_label || p.variation_name || "Opção"
    : "";
  const price = Number((p?.has_variations && selected?.price) || p?.price || 0);
  check(Number.isFinite(price) && price >= 0);
  const source = page ? "Página do produto" : "Loja";
  const client = { ...details, city: "", source, created_at: now };
  const slug = page
    ? p.slug ||
      p.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s-]/g, "")
        .trim()
        .replace(/\s+/g, "-")
    : "";
  const quote = {
    client_id: id,
    client_name: details.name,
    client_whatsapp: details.whatsapp,
    client_email: details.email,
    client_instagram: details.instagram,
    client_address: details.address,
    type: "produto",
    product_id: product,
    product_name: p?.name || "Orçamento personalizado",
    ...(page
      ? {
          product_slug: slug,
          product_url:
            "https://www.nmpersonalizadosltda.com.br/produto/" +
            encodeURIComponent(slug),
        }
      : {}),
    product_variation_label: label,
    product_variation_name: variation,
    product_variation_price: selected?.price || 0,
    quantity,
    unit_value: price,
    total_value: Math.round(price * quantity * 100) / 100,
    production_time: p?.production_time || "A combinar",
    valid_until: "",
    status: "aberto",
    source,
    seller: "Site",
    notes: variation
      ? label + ": " + variation + "\n" + details.notes
      : details.notes,
    created_at: now,
  };
  return { client, quote };
}
export async function save(db, body, ip) {
  const input = normalize(body);
  check(typeof body.key === "string" && /^[a-f0-9-]{36}$/.test(body.key));
  const now = new Date();
  const ref = (c, id) => db.collection(c).doc(id);
  const queue = db.collection("nm_notifications");
  const fingerprint = hash({
    ...input,
    whatsapp: input.whatsapp.replace(/\D/g, "").slice(-11),
  });
  const request = ref("nm_limits", hash(["key", body.key]));
  const recent = ref("nm_limits", fingerprint);
  const limits = [
    ["ip", ip, 10],
    ["phone", input.whatsapp.replace(/\D/g, "").slice(-10), 4],
    ["site", "all", 60],
  ].map(([kind, value, max]) => [ref("nm_limits", hash([kind, value])), max]);
  const q = db.collection("quotes").doc(),
    c = db.collection("clients").doc();
  return db.runTransaction(async (tx) => {
    const prev = (await tx.get(request)).data();
    if (prev) {
      check(prev.fingerprint === fingerprint, 409);
      return prev.id;
    }
    const match = (await tx.get(recent)).data();
    const link = (id) => {
      tx.set(request, { id, fingerprint, expires: new Date(+now + 86400000) });
      return id;
    };
    if (match && match.until > +now) return match.id;
    const counters = [];
    for (const [r, max] of limits) {
      const old = (await tx.get(r)).data();
      const counter =
        old?.until > +now
          ? old
          : {
              until: +now + 600000,
              count: 0,
              expires: new Date(+now + 86400000),
            };
      check(counter.count < max, 429);
      counters.push([r, { ...counter, count: counter.count + 1 }]);
    }
    const p = input.product
      ? (await tx.get(ref("products", input.product))).data()
      : null;
    const { client, quote } = records(input, p, c.id, now);
    for (const [r, data] of counters) tx.set(r, data);
    tx.create(c, client);
    tx.create(q, quote);
    if (process.env.WA_ENABLED === "true")
      tx.create(queue.doc(q.id), {
        state: "pending",
        attempt: 0,
        next: +now,
        created: +now,
        signature: hash([q.id, +now, 0, +now]),
      });
    tx.set(recent, {
      id: q.id,
      until: +now + 300000,
      expires: new Date(+now + 86400000),
    });
    return link(q.id);
  });
}
