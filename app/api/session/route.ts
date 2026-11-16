import { fail, json, readJson } from "@/lib/api";
import { normalizeParticipantCode } from "@/lib/ids";
import { clearParticipantSession, setParticipantSession } from "@/lib/session";
import { findParticipantByCode } from "@/lib/store";
import { nextStep } from "@/lib/flow";

// Rate-limit code entry per IP (README 15.7). In-memory is enough for one server.
const attempts = new Map<string, { n: number; reset: number }>();
const LIMIT = 10;
const WINDOW_MS = 60_000;

function limited(ip: string): boolean {
  const t = Date.now();
  const a = attempts.get(ip);
  if (!a || a.reset < t) {
    attempts.set(ip, { n: 1, reset: t + WINDOW_MS });
    return false;
  }
  a.n++;
  return a.n > LIMIT;
}

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (limited(ip)) return fail("Too many attempts. Wait a minute and try again.", 429);
  const body = await readJson<{ code?: string }>(req);
  const code = normalizeParticipantCode(body?.code ?? "");
  const p = code ? findParticipantByCode(code) : null;
  if (!p) return fail("We don't recognize that code. Check it and try again.", 404);
  await setParticipantSession(p.id);
  return json({ next: nextStep(p.id).path });
}

export async function DELETE() {
  await clearParticipantSession();
  return json({ ok: true });
}
