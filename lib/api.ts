import "server-only";
import { NextResponse } from "next/server";
import { currentParticipant } from "./session";
import { FinalizedError, getActiveSubmission } from "./store";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Wrap a handler: participant required; FinalizedError -> 409. */
export function withParticipant<T extends unknown[]>(
  fn: (p: NonNullable<Awaited<ReturnType<typeof currentParticipant>>>, ...args: T) => Promise<Response> | Response,
) {
  return async (...args: T) => {
    const p = await currentParticipant();
    if (!p) return fail("not_signed_in", 401);
    try {
      return await fn(p, ...args);
    } catch (e) {
      if (e instanceof FinalizedError) return fail("finalized", 409);
      // Never log request bodies (they can contain conversation text).
      console.error("[api]", (e as Error).message);
      return fail("server_error", 500);
    }
  };
}

export function draftSubmission(participantId: string) {
  const sub = getActiveSubmission(participantId);
  if (!sub) return null;
  return sub;
}

export async function readJson<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}
