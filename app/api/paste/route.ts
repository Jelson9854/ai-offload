import { fail, json, readJson, withParticipant } from "@/lib/api";
import { ensureSubmission, storeConversation } from "@/lib/store";
import { nextStep } from "@/lib/flow";

const MAX_CHARS = 2_000_000;

// The click-to-mark UI sends the confirmed turns. Pasted submissions are flagged
// as capture_method = paste, since pasted text can be edited (README 4.4).
export const POST = withParticipant(async (p, req: Request) => {
  const body = await readJson<{ messages?: { role: string; text: string }[]; tzOffsetMinutes?: number }>(req);
  const msgs = body?.messages;
  if (!Array.isArray(msgs) || msgs.length === 0) return fail("No messages found.");
  let total = 0;
  for (const m of msgs) {
    if ((m.role !== "user" && m.role !== "assistant") || typeof m.text !== "string") return fail("bad message");
    total += m.text.length;
  }
  if (total > MAX_CHARS) return fail("That paste is too large.", 413);
  const sub = ensureSubmission(p.id, typeof body?.tzOffsetMinutes === "number" ? body.tzOffsetMinutes : null);
  if (sub.status !== "draft") return fail("finalized", 409);
  storeConversation(sub.id, {
    provider: "other",
    captureMethod: "paste",
    parserVersion: "paste-1",
    title: null,
    sourceUrlHash: null,
    messages: msgs.map((m) => ({ role: m.role as "user" | "assistant", text: m.text, source_message_id: null, placeholders: [] })),
  });
  return json({ ok: true, next: nextStep(p.id).path });
});
