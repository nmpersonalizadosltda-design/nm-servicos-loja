import { waitUntil } from "@vercel/functions";
import { authorize, database, route } from "../server/admin.js";
import { check } from "../server/quotes.js";
import { saveOrder } from "../server/orders.js";
import { deliver, drain } from "../server/meta.js";

export default route(async (req) => {
  await authorize(req);
  check(req.headers["content-type"]?.split(";")[0] === "application/json", 415);
  check(JSON.stringify(req.body || {}).length < 100000, 413);
  const db = database();
  const id = await saveOrder(db, req.body);
  if (process.env.WA_ENABLED === "true" && process.env.WA_ORDER_TEMPLATE)
    waitUntil(
      Promise.all([deliver(db, id), drain(db, 2)]).catch(() =>
        console.error("NM fila pedido", id),
      ),
    );
  return { id };
});
