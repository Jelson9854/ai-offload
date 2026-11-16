import { fail, json, readJson, withParticipant } from "@/lib/api";
import { checkShareLink, urlHash } from "@/lib/urls";
import { enqueueCapture, ensureSubmission } from "@/lib/store";
import { nextStep } from "@/lib/flow";

export const POST = withParticipant(async (p, req: Request) => {
  const body = await readJson<{ url?: string; tzOffsetMinutes?: number }>(req);
  // Validate the URL pattern instantly; reject before any network request (README 4.2).
  const check = checkShareLink(body?.url ?? "");
  if (!check.ok) return json({ error: check.code, message: check.message }, 422);
  const sub = ensureSubmission(p.id, typeof body?.tzOffsetMinutes === "number" ? body.tzOffsetMinutes : null);
  if (sub.status !== "draft") return fail("finalized", 409);
  enqueueCapture(sub.id, check.provider, check.url, urlHash(check.url));
  return json({ ok: true, next: nextStep(p.id).path });
});
