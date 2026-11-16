import { sha256 } from "./normalize";

export type LinkProvider = "chatgpt" | "claude";

export type LinkCheck =
  | { ok: true; provider: LinkProvider; url: string }
  | { ok: false; code: "copilot_school" | "unsupported" | "invalid"; message: string };

// Only these exact shapes are ever fetched (README 4.2). Everything else is rejected
// before any network request.
const PATTERNS: { provider: LinkProvider; re: RegExp; origin: string; path: string }[] = [
  { provider: "chatgpt", re: /^\/share\/([A-Za-z0-9-]{8,80})\/?$/, origin: "https://chatgpt.com", path: "/share/" },
  { provider: "claude", re: /^\/share\/([A-Za-z0-9-]{8,80})\/?$/, origin: "https://claude.ai", path: "/share/" },
];

const HOSTS: Record<string, LinkProvider> = {
  "chatgpt.com": "chatgpt",
  "claude.ai": "claude",
};

export const PASTE_INSTRUCTIONS =
  "Open the conversation, scroll to the very top so all messages load, select the whole conversation, copy it, and paste it here.";

export function checkShareLink(input: string): LinkCheck {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return { ok: false, code: "invalid", message: "That doesn't look like a link. Paste the full share link, starting with https://." };
  }
  const host = u.hostname.toLowerCase();
  if (host === "copilot.cloud.microsoft" || host.endsWith(".copilot.cloud.microsoft") || host === "m365.cloud.microsoft") {
    return {
      ok: false,
      code: "copilot_school",
      message: "Microsoft Copilot school links need a sign-in and can't be read. Please use copy-paste instead. " + PASTE_INSTRUCTIONS,
    };
  }
  const provider = HOSTS[host];
  if (!provider || u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) {
    return {
      ok: false,
      code: "unsupported",
      message: "We can read share links from ChatGPT (chatgpt.com/share/...) and Claude (claude.ai/share/...). For other tools, please use copy-paste.",
    };
  }
  const pat = PATTERNS.find((p) => p.provider === provider)!;
  const m = pat.re.exec(u.pathname);
  if (!m) {
    return {
      ok: false,
      code: "invalid",
      message: `That isn't a share link. In ${provider === "chatgpt" ? "ChatGPT" : "Claude"}, open the chat, click Share, create the link, and paste it here.`,
    };
  }
  return { ok: true, provider, url: normalizeShareUrl(pat.origin, pat.path, m[1]) };
}

/** Canonical form: no query string, no fragment, no trailing slash. Used before hashing (README 15.7). */
function normalizeShareUrl(origin: string, path: string, id: string): string {
  return `${origin}${path}${id}`;
}

export function urlHash(normalizedUrl: string): string {
  return sha256(normalizedUrl);
}

/** Hosts a captured page may end up on without that counting as a sign-in wall. */
export function isExpectedFinalUrl(provider: LinkProvider, finalUrl: string): { ok: boolean; reason?: string } {
  let u: URL;
  try {
    u = new URL(finalUrl);
  } catch {
    return { ok: false, reason: "bad_final_url" };
  }
  const expectedHost = provider === "chatgpt" ? "chatgpt.com" : "claude.ai";
  if (u.hostname !== expectedHost) return { ok: false, reason: "redirected_off_host" };
  if (/^\/(login|auth|signin|sign-in|signup)(\/|$)/i.test(u.pathname)) return { ok: false, reason: "login_redirect" };
  if (!u.pathname.startsWith("/share/")) return { ok: false, reason: "left_share_page" };
  return { ok: true };
}
