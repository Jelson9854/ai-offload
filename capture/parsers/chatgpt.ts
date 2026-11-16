import type { ParsedMessage } from "@/lib/conversation";
import { normalizeText } from "@/lib/normalize";
import { extractText } from "./text";
import type { ProviderParser } from "./types";

// Selectors observed 2026-11-16 (README 4.3). Bump the version on any change.
const MESSAGE = "[data-message-author-role]";

export const chatgptParser: ProviderParser = {
  provider: "chatgpt",
  version: "chatgpt-1",
  messageSelector: MESSAGE,
  parse(doc) {
    const seen = new Set<string>();
    const messages: ParsedMessage[] = [];
    // querySelectorAll returns document order.
    for (const el of Array.from(doc.querySelectorAll(MESSAGE))) {
      // Skip a match nested inside another match (avoids duplicates).
      if (el.parentElement?.closest(MESSAGE)) continue;
      const role = el.getAttribute("data-message-author-role");
      if (role !== "user" && role !== "assistant") continue; // system/tool roles are not shown to students
      const id = el.getAttribute("data-message-id");
      if (id) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      const { text, placeholders } = extractText(el, {
        replace: [{ selector: "[data-testid*='file'], [class*='file-tile']", token: "[File]", placeholder: "file" }],
      });
      const clean = normalizeText(text);
      if (!clean.trim() && placeholders.length === 0) continue;
      messages.push({ role, text: clean, source_message_id: id, placeholders });
    }
    const t = doc.title ?? "";
    const title = t.startsWith("ChatGPT - ") ? t.slice("ChatGPT - ".length).trim() || null : null;
    return { title, messages };
  },
};
