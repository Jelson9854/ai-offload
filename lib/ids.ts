import { randomBytes, randomUUID } from "node:crypto";

export const uuid = () => randomUUID();

// Crockford base32 without ambiguous characters (no I, L, O, U).
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function randomCode(len: number): string {
  const bytes = randomBytes(len);
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHABET[bytes[i] % 32];
  return s;
}

/** Long random participant codes (README 15.7): 16 chars ≈ 80 bits, shown as XXXX-XXXX-XXXX-XXXX. */
export function newParticipantCode(): string {
  return randomCode(16).match(/.{4}/g)!.join("-");
}

export function normalizeParticipantCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .match(/.{1,4}/g)
    ?.join("-") ?? "";
}

export function newCompletionCode(): string {
  return randomCode(8).match(/.{4}/g)!.join("-");
}
