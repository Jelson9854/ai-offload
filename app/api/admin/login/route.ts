import { fail, json, readJson } from "@/lib/api";
import { adminSecretMatches, setAdminSession } from "@/lib/session";

export async function POST(req: Request) {
  const b = await readJson<{ secret?: string }>(req);
  if (!b?.secret || !adminSecretMatches(b.secret)) return fail("wrong secret", 403);
  await setAdminSession();
  return json({ ok: true });
}
