import { fail, json, readJson, withParticipant } from "@/lib/api";
import { addRedaction, getActiveSubmission, removeRedactions } from "@/lib/store";

// One redaction per request, against the current stored text (README 15.5).
export const POST = withParticipant(async (p, req: Request) => {
  const b = await readJson<{ messageId: string; start: number; end: number; text: string }>(req);
  if (!b || typeof b.messageId !== "string" || !Number.isInteger(b.start) || !Number.isInteger(b.end) || typeof b.text !== "string") {
    return fail("bad request");
  }
  const sub = getActiveSubmission(p.id);
  if (!sub) return fail("no submission", 409);
  const r = addRedaction(sub.id, b.messageId, b.start, b.end, b.text);
  if (!r.ok) return fail(r.error, 409);
  return json(r);
});

/** Undo (before finalize only). */
export const DELETE = withParticipant(async (p, req: Request) => {
  const b = await readJson<{ messageId: string; ids: string[] }>(req);
  if (!b || typeof b.messageId !== "string" || !Array.isArray(b.ids)) return fail("bad request");
  const sub = getActiveSubmission(p.id);
  if (!sub) return fail("no submission", 409);
  return json(removeRedactions(sub.id, b.messageId, b.ids));
});
