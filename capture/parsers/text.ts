import type { Placeholder } from "@/lib/conversation";

// Deterministic DOM -> plain text. Works on a jsdom Document (tests and the worker
// both parse page.content() through jsdom), so fixtures and live pages take the
// same code path. Approximates innerText: block elements break lines, <pre>/<code>
// blocks and `white-space: pre*` elements keep their exact text, and leading
// whitespace is never trimmed.

const PARA_BLOCKS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "BLOCKQUOTE", "UL", "OL", "TABLE", "HR"]);
const LINE_BLOCKS = new Set(["DIV", "LI", "TR", "SECTION", "ARTICLE", "HEADER", "FOOTER", "DD", "DT", "FIGURE"]);
const DROP = "button, script, style, noscript, template, svg, [aria-hidden='true'], .sr-only, [class*='sr-only'], [class*='visually-hidden'], [hidden]";

export interface ExtractOptions {
  /** Elements replaced by a placeholder token, e.g. tool pills -> [Tool]. */
  replace?: { selector: string; token: string; placeholder: Placeholder }[];
}

export interface Extracted {
  text: string;
  placeholders: Placeholder[];
}

export function extractText(el: Element, opts: ExtractOptions = {}): Extracted {
  const root = el.cloneNode(true) as Element;
  const doc = root.ownerDocument!;
  const placeholders: Placeholder[] = [];

  // Replacements first (a tool pill may contain a button we'd otherwise drop).
  // The token goes in its own block so it sits on its own line.
  for (const r of opts.replace ?? []) {
    for (const node of Array.from(root.querySelectorAll(r.selector))) {
      const block = doc.createElement("div");
      block.textContent = r.token;
      node.replaceWith(block);
      placeholders.push(r.placeholder);
    }
  }
  for (const img of Array.from(root.querySelectorAll("img"))) {
    if (!root.contains(img)) continue; // removed along with an earlier image's button
    // Avatars, icons and source favicons are decorative; content images get a placeholder.
    const alt = img.getAttribute("alt") ?? "";
    const src = img.getAttribute("src") ?? "";
    if (/avatar|icon|logo/i.test(alt + " " + (img.getAttribute("class") ?? "")) || /favicon/i.test(src)) {
      img.remove();
      continue;
    }
    const block = doc.createElement("div");
    block.textContent = "[Image]";
    // Content images are often wrapped in a button (e.g. ChatGPT image carousels);
    // replace the button, since buttons are dropped below.
    (img.closest("button") ?? img).replaceWith(block);
    placeholders.push("image");
  }
  for (const node of Array.from(root.querySelectorAll(DROP))) node.remove();

  const out: string[] = [];
  walk(root, out, false);
  // Clean up: trailing spaces on lines, 3+ newlines -> 2, no blank lines at the
  // very start/end. Leading indentation is kept.
  const text = out
    .join("")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "");
  return { text, placeholders: Array.from(new Set(placeholders)) };
}

// Elements whose whitespace the page preserves. User messages are usually rendered
// this way. The live capture tags elements with their computed style
// (`data-aio-ws`, see capture/headless.ts); fixtures fall back to Tailwind
// `whitespace-pre*` classes or an inline white-space style.
function preservesWhitespace(el: Element): boolean {
  if (el.hasAttribute("data-aio-ws")) return true;
  const cls = el.getAttribute("class") ?? "";
  if (/(^|\s)whitespace-(pre|pre-wrap|pre-line|break-spaces)(\s|$)/.test(cls)) return true;
  return /white-space\s*:\s*(pre|break-spaces)/i.test(el.getAttribute("style") ?? "");
}

function walk(node: Node, out: string[], pre: boolean) {
  if (node.nodeType === 3) {
    const raw = node.nodeValue ?? "";
    if (pre) {
      if (raw) out.push(raw);
      return;
    }
    // Collapse whitespace like the browser does, and don't start a line with a
    // space produced by collapsed source whitespace.
    let t = raw.replace(/[ \t\n\r\f]+/g, " ");
    const prev = out.length ? out[out.length - 1] : "\n";
    if (prev.endsWith("\n") || prev.endsWith(" ")) t = t.replace(/^ /, "");
    if (t) out.push(t);
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  const tag = el.tagName;
  if (tag === "BR") {
    out.push("\n");
    return;
  }
  if (tag === "PRE") {
    // Code block: use the <code> element if present, so language labels and
    // toolbar text in the pre's header are skipped. Exact text, no collapsing.
    const code = el.querySelector("code");
    out.push("\n\n", (code ?? el).textContent ?? "", "\n\n");
    return;
  }
  const keep = pre || preservesWhitespace(el);
  const para = PARA_BLOCKS.has(tag);
  const line = LINE_BLOCKS.has(tag);
  if (para) out.push("\n\n");
  else if (line) out.push("\n");
  for (const child of Array.from(el.childNodes)) walk(child, out, keep);
  if (para) out.push("\n\n");
  else if (line) out.push("\n");
}
