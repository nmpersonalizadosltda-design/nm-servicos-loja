import { database, route } from "../server/admin.js";
import { check } from "../server/quotes.js";
import { drain } from "../server/meta.js";
export default route(async (req) => {
  check(req.method === "GET", 405);
  check(
    process.env.CRON_SECRET?.length >= 32 &&
      req.headers.authorization === "Bearer " + process.env.CRON_SECRET,
    403,
  );
  if (process.env.WA_ENABLED !== "true") return { enabled: false };
  const db = database();
  return { checked: await drain(db) };
});
