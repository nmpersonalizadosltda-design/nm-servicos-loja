import { check, hash } from "./quotes.js";

function manualOrder(input, now) {
  check(input && typeof input === "object" && !Array.isArray(input));
  const order = {};
  for (const field of [
    "client_id",
    "client_name",
    "client_whatsapp",
    "product_id",
    "product_name",
    "variation_name",
    "variation_id",
    "variation_value",
    "payment_due_date",
    "payment_status",
    "payment_method",
    "order_status",
    "delivery_date",
    "delivery_time",
    "delivery_type",
    "delivery_address",
    "priority",
    "notes",
    "internal_notes",
  ]) {
    const value = input[field] ?? "";
    check(typeof value === "string" || typeof value === "number");
    order[field] = value;
  }
  check(String(order.client_name).trim() && String(order.product_name).trim());
  const quantity = Number(input.quantity),
    unit_value = Number(input.unit_value),
    signal_value = Number(input.signal_value || 0);
  const total_value = Math.round(quantity * unit_value * 100) / 100;
  check(
    Number.isFinite(total_value) &&
      Number.isFinite(signal_value) &&
      quantity > 0 &&
      unit_value >= 0,
  );
  return {
    ...order,
    quantity,
    unit_value,
    total_value,
    signal_value,
    remaining_value: Math.max(total_value - signal_value, 0),
    created_at: now,
    updated_at: now,
  };
}

export async function saveOrder(db, body) {
  const { quoteId, key, order } = body || {};
  check(
    quoteId
      ? typeof quoteId === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(quoteId)
      : typeof key === "string" && /^[a-f0-9-]{36}$/.test(key),
  );
  const now = new Date();
  const pedidoRef = db.collection("orders").doc();
  return db.runTransaction(async (tx) => {
    if (quoteId) {
      const quoteRef = db.collection("quotes").doc(quoteId);
      const data = (await tx.get(quoteRef)).data();
      check(data, 404);
      if (data.order_id) return data.order_id;
      check(!data.converted_to_order && data.status !== "Convertido", 409);
      const orcamento = { ...data, id: quoteId };
      const quantidade = Number(orcamento.quantity || 1);
      const valorUnitario = Number(
        orcamento.unit_value || orcamento.price || orcamento.total_value || 0,
      );
      const valorTotal = Number(
        orcamento.total_value || valorUnitario * quantidade,
      );

      tx.create(pedidoRef, {
        quote_id: orcamento.id,

        client_id: orcamento.client_id || "",
        client_name: orcamento.client_name || "",
        client_whatsapp: orcamento.client_whatsapp || "",
        client_email: orcamento.client_email || "",
        client_instagram: orcamento.client_instagram || "",
        client_address: orcamento.client_address || "",

        product_id: orcamento.product_id || "",
        product_name: orcamento.product_name || "Produto personalizado",
        product_variation_label: orcamento.product_variation_label || "",
        product_variation_name: orcamento.product_variation_name || "",
        quantity: quantidade,
        unit_value: valorUnitario,
        total_value: valorTotal,

        signal_value: 0,
        remaining_value: valorTotal,

        payment_method: "pix",
        payment_status: "nao_pago",

        order_status: "aguardando_sinal",
        production_status: "a_confirmar",

        delivery_date: orcamento.delivery_date || "",
        production_time: orcamento.production_time || "A combinar",

        notes: orcamento.notes || "",
        internal_notes: `Convertido automaticamente do orçamento ${orcamento.id}`,

        source: "Orçamento",
        created_at: now,
        updated_at: now,
      });

      tx.create(db.collection("production").doc(), {
        order_id: pedidoRef.id,
        quote_id: orcamento.id,
        client_name: orcamento.client_name || "",
        client_whatsapp: orcamento.client_whatsapp || "",
        product_name: orcamento.product_name || "Produto personalizado",
        product_variation_label: orcamento.product_variation_label || "",
        product_variation_name: orcamento.product_variation_name || "",
        quantity: quantidade,
        status: "a_confirmar",
        delivery_date: orcamento.delivery_date || "",
        notes: orcamento.notes || "",
        created_at: now,
        updated_at: now,
      });

      tx.update(quoteRef, {
        status: "Convertido",
        converted_to_order: true,
        order_id: pedidoRef.id,
        converted_at: now,
        updated_at: now,
      });
    } else {
      const ref = db.collection("nm_limits").doc(hash(["order", key]));
      const previous = (await tx.get(ref)).data();
      if (previous) return previous.id;
      tx.create(pedidoRef, manualOrder(order, now));
      tx.create(ref, { id: pedidoRef.id, expires: new Date(+now + 86400000) });
    }
    if (process.env.WA_ENABLED === "true" && process.env.WA_ORDER_TEMPLATE) {
      tx.create(db.collection("nm_notifications").doc(pedidoRef.id), {
        kind: "order",
        state: "pending",
        attempt: 0,
        next: +now,
        created: +now,
        signature: hash(["order", pedidoRef.id, +now, 0, +now]),
      });
    }
    return pedidoRef.id;
  });
}
