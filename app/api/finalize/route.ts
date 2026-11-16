import { fail, json, readJson, withParticipant } from "@/lib/api";
import { finalize, getActiveSubmission, getConversation } from "@/lib/store";

export const POST = withParticipant(async (p, req: Request) => {
  const b = await readJson<{ reviewed?: boolean }>(req);
  if (b?.reviewed !== true) return fail("Please confirm you reviewed the conversation.", 422);
  const sub = getActiveSubmission(p.id);
  if (!sub || !getConversation(sub.id)) return fail("no conversation", 409);
  if (!sub.conversationConfirmedAt && sub.status === "draft") return fail("Please confirm the conversation first.", 409);
  const r = finalize(sub.id); // idempotent
  return json({ ok: true, completionCode: r.completionCode });
});
