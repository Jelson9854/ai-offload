import type { ParsedMessage } from "@/lib/conversation";
import { normalizeText } from "@/lib/normalize";
import { extractText } from "./text";
import type { ProviderParser } from "./types";

// Selectors observed 2026-11-16 (README 4.3). Bump the version on any change.
const USER = "[data-testid='user-message']";
const ASSISTANT = "[data-testid='assistant-message']";
const TOOL = "[data-testid='tool-status-pill']";

// Screen-reader labels that leak into message text ("You said:" was seen in testing).
const LABEL_RE = /^(You said|Claude said|Claude responded|Assistant said):\s*/i;

export const claudeParser: ProviderParser = {
  provider: "claude",
  version: "claude-1",
  messageSelector: `${USER}, ${ASSISTANT}`,
  parse(doc) {
    // Read only message elements, never the page body: the "Shared by <name>"
    // header must never reach storage.
    const messages: ParsedMessage[] = [];
    for (const el of Array.from(doc.querySelectorAll(`${USER}, ${ASSISTANT}`))) {
      if (el.parentElement?.closest(`${USER}, ${ASSISTANT}`)) continue;
      const role = el.matches(USER) ? "user" : "assistant";
      // Prefer the response body if present; tool pills may sit beside it, so
      // fall back to the whole element when there are tool pills.
      const body = role === "assistant" && !el.querySelector(TOOL) ? el.querySelector(".font-claude-response") ?? el : el;
      const { text, placeholders } = extractText(body, {
        replace: [
          { selector: TOOL, token: "[Tool]", placeholder: "tool" },
          { selector: "[data-testid*='file-thumbnail'], [data-testid*='attachment']", token: "[File]", placeholder: "file" },
        ],
      });
      const clean = normalizeText(text).replace(LABEL_RE, "");
      if (!clean.trim() && placeholders.length === 0) continue;
      messages.push({ role, text: clean, source_message_id: null, placeholders });
    }
    const t = (doc.title ?? "").replace(/\s*[|\-–]\s*Claude\s*$/, "").trim();
    return { title: t && t !== "Claude" ? t : null, messages };
  },
};
