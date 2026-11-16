import { json, withParticipant } from "@/lib/api";
import { getActiveSubmission, getConversation, getMessages, latestJob } from "@/lib/store";
import { captureFailureMessage } from "@/lib/capture-messages";

// The UI stops waiting after this long and offers paste (README 15.1).
const UI_GIVE_UP_MS = 45_000;

export const GET = withParticipant(async (p) => {
  const sub = getActiveSubmission(p.id);
  if (!sub) return json({ state: "none" });
  const conv = getConversation(sub.id);
  const job = latestJob(sub.id);
  if (conv && (!job || job.status === "done" || conv.captureMethod !== "headless")) {
    return json({ state: "ready", messageCount: getMessages(conv.id).length, method: conv.captureMethod });
  }
  if (!job) return json({ state: "none" });
  if (job.status === "failed") {
    return json({ state: "failed", code: job.failureCode, message: captureFailureMessage(job.failureCode) });
  }
  if (job.status === "done") return json({ state: "ready" });
  if (Date.now() - job.createdAt > UI_GIVE_UP_MS) {
    return json({ state: "failed", code: "slow", message: captureFailureMessage("slow") });
  }
  return json({ state: job.status }); // queued | running
});
