import { database, route, authorize } from "../server/admin.js";
import { probe } from "../server/meta.js";
export default route(async (req) => {
  await authorize(req);
  await probe();
  const jobs = database().collection("nm_notifications");
  const states = [
    "pending",
    "sending",
    "unknown",
    "configuration",
    "rejected",
    "exhausted",
    "expired",
  ];
  const counts = await Promise.all(
    states.map(
      async (s) =>
        (await jobs.where("state", "==", s).count().get()).data().count,
    ),
  );
  const failures = await jobs.where("delivery", "==", "failed").count().get();
  const delivered = await jobs.where("delivery", "==", "delivered").count().get();
  return {
    delivered: delivered.data().count,
    failed: failures.data().count,
    enabled: process.env.WA_ENABLED === "true",
    pending: counts[0],
    sending: counts[1],
    review: counts.slice(2).reduce((a, b) => a + b, 0),
  };
});
