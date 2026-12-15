import { database } from "../server/admin.js";
import { verify, receipt } from "../server/status.js";
import { check } from "../server/quotes.js";
import { Buffer } from "node:buffer";
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") {
      const token = process.env.WA_VERIFY_TOKEN;
      check(
        token?.length >= 32 &&
          req.query["hub.mode"] === "subscribe" &&
          req.query["hub.verify_token"] === token,
        403,
      );
      return res.status(200).end(String(req.query["hub.challenge"]));
    }
    check(req.method === "POST", 405);
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      check(size <= 1048576, 413);
      chunks.push(Buffer.from(chunk));
    }
    const data = verify(
      Buffer.concat(chunks),
      req.headers["x-hub-signature-256"],
      process.env.WA_APP_SECRET,
    );
    for (const entry of data.entry || [])
      for (const change of entry.changes || []) {
        const value = change.value;
        if (
          !process.env.WA_PHONE_ID ||
          value?.metadata?.phone_number_id !== process.env.WA_PHONE_ID
        )
          continue;
        for (const item of value.statuses || [])
          if (item.recipient_id === process.env.WA_TO)
            await receipt(database(), item);
      }
    return res.status(200).end("OK");
  } catch (e) {
    return res.status(e.http || 503).end();
  }
}
