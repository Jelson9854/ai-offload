import { fail, json, withParticipant } from "@/lib/api";
import { confirmConversation, getActiveSubmission, getConversation } from "@/lib/store";

/** "Is this your conversation? N messages found" -> yes. */
export const POST = withParticipant(async (p) => {
  const sub = getActiveSubmission(p.id);
  if (!sub || !getConversation(sub.id)) return fail("no conversation", 409);
  confirmConversation(sub.id);
  return json({ ok: true });
});
