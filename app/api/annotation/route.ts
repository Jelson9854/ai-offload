import { fail, json, withParticipant } from "@/lib/api";
import { getActiveSubmission, saveAnnotation } from "@/lib/store";

const MAX = 20_000;

// Accepts JSON from fetch and from navigator.sendBeacon (a text/plain or JSON blob).
export const POST = withParticipant(async (p, req: Request) => {
  let body: { messageId?: string | null; text?: string; seq?: number } | null = null;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return fail("bad request");
  }
  if (!body || typeof body.text !== "string" || typeof body.seq !== "number") return fail("bad request");
  if (body.text.length > MAX) return fail("too long", 413);
  const sub = getActiveSubmission(p.id);
  if (!sub) return fail("no submission", 409);
  saveAnnotation(sub.id, body.messageId ?? null, body.text, body.seq);
  return json({ ok: true });
});
