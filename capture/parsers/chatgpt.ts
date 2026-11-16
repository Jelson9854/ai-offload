import type { ParsedMessage } from "@/lib/conversation";
import { normalizeText } from "@/lib/normalize";
import { extractText } from "./text";
import type { ProviderParser } from "./types";

// chatgpt-1 (README 4.3, 2026-11-16): [data-message-author-role] + data-message-id.
// chatgpt-2 (seen on a live share page 2026-11-16): <li data-message-role> with the
// message id in `id`, atomic CSS class names. Both shapes are accepted.
const MESSAGE = "[data-message-role], [data-message-author-role]";

// Screen-reader labels ("You said:", "ChatGPT said:") if they ever carry text.
const LABEL_RE = /^(You said|ChatGPT said):\s*/i;

export const chatgptParser: ProviderParser = {
  provider: "chatgpt",
  version: "chatgpt-2",
  messageSelector: MESSAGE,
  parse(doc) {
    const seen = new Set<string>();
    const messages: ParsedMessage[] = [];
    // querySelectorAll returns document order.
    for (const el of Array.from(doc.querySelectorAll(MESSAGE))) {
      // Skip a match nested inside another match (avoids duplicates).
      if (el.parentElement?.closest(MESSAGE)) continue;
      const role = el.getAttribute("data-message-role") ?? el.getAttribute("data-message-author-role");
      if (role !== "user" && role !== "assistant") continue; // system/tool roles are not shown to students
      const id = el.getAttribute("data-message-id") ?? (el.id || null);
      if (id) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      const { text, placeholders } = extractText(el, {
        replace: [{ selector: "[data-testid*='file'], [class*='file-tile']", token: "[File]", placeholder: "file" }],
      });
      const clean = normalizeText(text).replace(LABEL_RE, "");
      if (!clean.trim() && placeholders.length === 0) continue;
      messages.push({ role, text: clean, source_message_id: id, placeholders });
    }
    const t = (doc.title ?? "").trim();
    const title = t.startsWith("ChatGPT - ") ? t.slice("ChatGPT - ".length).trim() || null : t && t !== "ChatGPT" ? t : null;
    return { title, messages };
  },
};
