import { createHash } from "node:crypto";

/**
 * Normalize text once at ingest, before hashing and storing (README 15.2).
 * CRLF/CR -> LF, non-breaking spaces -> space, zero-width characters removed.
 * Leading whitespace is never trimmed.
 */
export function normalizeText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/[   ]/g, " ")
    .replace(/[​‌‍⁠﻿]/g, "");
}

export function sha256(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

/** Hash of the normalized message text, used for duplicate detection. */
export function contentHash(messages: { role: string; text: string }[]): string {
  return sha256(messages.map((m) => `${m.role}\u0000${normalizeText(m.text).trim()}`).join("\u0001"));
}
