import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";
import { check } from "./quotes.js";
export function verify(raw, signature, secret) {
  check(secret && /^sha256=[a-f0-9]{64}$/.test(signature || ""), 403);
  const mac = createHmac("sha256", secret).update(raw).digest();
  check(timingSafeEqual(mac, Buffer.from(signature.slice(7), "hex")), 403);
  return JSON.parse(raw.toString("utf8"));
}
export async function receipt(db, event) {
  const id = event.biz_opaque_callback_data;
  if (
    !/^[a-zA-Z0-9]{20}$/.test(id || "") ||
    !["read", "delivered", "failed"].includes(event.status)
  )
    return;
  const ref = db.collection("nm_notifications").doc(id);
  await db.runTransaction(async (tx) => {
    const job = (await tx.get(ref)).data();
    if (
      !job ||
      job.delivery === "delivered" ||
      !["sending", "accepted", "unknown"].includes(job.state)
    )
      return;
    tx.update(ref, {
      delivery: event.status === "failed" ? "failed" : "delivered",
      receiptAt: Date.now(),
    });
  });
}
