import { waitUntil } from "@vercel/functions";
import { database, route } from "../server/admin.js";
import { save, check } from "../server/quotes.js";
import { deliver, drain } from "../server/meta.js";
export default route(async (req) => {
  check(req.method === "POST", 405);
  check(
    [
      "https://www.nmpersonalizadosltda.com.br",
      "https://nmpersonalizadosltda.com.br",
    ].includes(req.headers.origin),
    403,
  );
  check(req.headers["content-type"]?.split(";")[0] === "application/json", 415);
  check(JSON.stringify(req.body || {}).length <= 8000, 413);
  const ip =
    req.headers["x-vercel-forwarded-for"]?.split(",")[0]?.trim() ||
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim();
  check(ip, 403);
  const db = database();
  const id = await save(db, req.body, ip);
  if (process.env.WA_ENABLED === "true")
    waitUntil(
      Promise.all([deliver(db, id), drain(db, 2)]).catch(() =>
        console.error("NM fila", id),
      ),
    );
  return { id };
});
