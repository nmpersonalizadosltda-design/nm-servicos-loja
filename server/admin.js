import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { check } from "./quotes.js";
export function database() {
  if (!getApps().length) {
    const account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
    check(account.project_id === "nm-servicos-sistema", 503);
    initializeApp({ credential: cert(account) });
  }
  return getFirestore();
}
export async function authorize(req) {
  check(req.method === "POST", 405);
  check(process.env.WA_ADMIN_UID, 503);
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  check(token, 401);
  database();
  const user = await getAuth()
    .verifyIdToken(token, true)
    .catch(() => null);
  check(user?.uid === process.env.WA_ADMIN_UID, 403);
}
export function route(handler) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      return res.status(200).json(await handler(req));
    } catch (e) {
      const status = e.http || 503;
      if (status >= 500) console.error("NM API", status);
      return res.status(status).json({ ok: false });
    }
  };
}
