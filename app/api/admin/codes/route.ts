import { fail, json, readJson } from "@/lib/api";
import { newParticipantCode } from "@/lib/ids";
import { isAdmin } from "@/lib/session";
import { createParticipants } from "@/lib/store";

/** Issue new participant codes (how codes reach students is OPEN, README 16.13). */
export async function POST(req: Request) {
  if (!(await isAdmin())) return fail("forbidden", 403);
  const b = await readJson<{ count?: number }>(req);
  const n = Math.min(Math.max(Math.floor(b?.count ?? 1), 1), 200);
  const codes = Array.from({ length: n }, newParticipantCode);
  createParticipants(codes);
  return json({ codes });
}
