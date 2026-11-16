import "server-only";
import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getParticipant } from "./store";

// After code entry the session lives in an httpOnly cookie, never the URL (README 15.7).
const COOKIE = "aio_session";
const ADMIN_COOKIE = "aio_admin";

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set in production");
  return "dev-only-session-secret";
}

function sign(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function verify(token: string | undefined): string | null {
  if (!token) return null;
  const i = token.lastIndexOf(".");
  if (i < 0) return null;
  const value = token.slice(0, i);
  const a = Buffer.from(token.slice(i + 1));
  const b = Buffer.from(sign(value));
  return a.length === b.length && timingSafeEqual(a, b) ? value : null;
}

const cookieOpts = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/" };

export async function setParticipantSession(participantId: string) {
  (await cookies()).set(COOKIE, `${participantId}.${sign(participantId)}`, { ...cookieOpts, maxAge: 60 * 60 * 24 * 30 });
}

export async function clearParticipantSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentParticipant() {
  const id = verify((await cookies()).get(COOKIE)?.value);
  return id ? getParticipant(id) : null;
}

// ---------------------------------------------------------------- admin

export function adminSecretMatches(input: string): boolean {
  const s = process.env.ADMIN_SECRET ?? (process.env.NODE_ENV === "production" ? "" : "admin");
  if (!s) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(s);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function setAdminSession() {
  (await cookies()).set(ADMIN_COOKIE, `admin.${sign("admin")}`, { ...cookieOpts, maxAge: 60 * 60 * 8 });
}

export async function isAdmin(): Promise<boolean> {
  return verify((await cookies()).get(ADMIN_COOKIE)?.value) === "admin";
}
