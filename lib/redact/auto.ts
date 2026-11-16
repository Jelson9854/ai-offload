// Automated redaction pass (README 6.1). Pure functions with no Node imports, so the
// same code can run in the browser for phase 2 uploads.
//
// Patterns follow well-known secret formats (the gitleaks / GitHub secret-scanning
// style of specific prefixes), not generic "long random string" rules, so hashes,
// UUIDs and base64 in code are left alone (README 15.5).

export type AutoCategory = "private_key" | "api_key" | "jwt" | "url_credentials" | "email" | "phone" | "user_path";

export interface Range {
  start: number;
  end: number;
}

export interface AutoHit extends Range {
  category: AutoCategory;
}

interface Rule {
  category: AutoCategory;
  re: RegExp;
  /** Which capture group is the sensitive part; 0 = whole match. */
  group?: number;
}

const RULES: Rule[] = [
  { category: "private_key", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
  // Anthropic, OpenAI (incl. project keys)
  { category: "api_key", re: /\bsk-(?:ant-|proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/g },
  // AWS access key id
  { category: "api_key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  // GitHub tokens
  { category: "api_key", re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g },
  // Slack
  { category: "api_key", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  // Google API key
  { category: "api_key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  // Stripe live keys
  { category: "api_key", re: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/g },
  // Hugging Face
  { category: "api_key", re: /\bhf_[A-Za-z0-9]{30,}\b/g },
  { category: "jwt", re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  // scheme://user:pass@host -> redact "user:pass"
  { category: "url_credentials", re: /\b[a-z][a-z0-9+.-]*:\/\/([^\s\/:@]+:[^\s\/@]+)@/gi, group: 1 },
  { category: "email", re: /\b[A-Za-z0-9._%+-]+@(?!(?:example\.(?:com|org|net)|test\.com)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  // Phone numbers need separators, so plain digit runs in code are left alone.
  { category: "phone", re: /(?<![\w.])(?:\+?1[ .-])?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\w.])/g },
  // Usernames inside home-directory paths -> redact only the username segment.
  { category: "user_path", re: /\/(?:Users|home)\/([^\/\s'"`]+)/g, group: 1 },
  { category: "user_path", re: /[A-Za-z]:\\{1,2}Users\\{1,2}([^\\\s'"`]+)/g, group: 1 },
];

const GENERIC_HOME_NAMES = new Set(["Public", "Shared", "Default", "runner", "user", "username", "you", "<name>", "USERNAME", "<username>", "$USER"]);

export function findAutoRedactions(text: string): AutoHit[] {
  const hits: AutoHit[] = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    for (const m of text.matchAll(rule.re)) {
      const g = rule.group ?? 0;
      const part = m[g];
      if (!part) continue;
      if (rule.category === "user_path" && GENERIC_HOME_NAMES.has(part)) continue;
      const offset = g === 0 ? 0 : m[0].indexOf(part);
      const start = m.index! + offset;
      hits.push({ start, end: start + part.length, category: rule.category });
    }
  }
  return dropOverlaps(hits);
}

/** Keep the earliest/longest hit where hits overlap. */
function dropOverlaps(hits: AutoHit[]): AutoHit[] {
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: AutoHit[] = [];
  for (const h of hits) {
    const last = out[out.length - 1];
    if (last && h.start < last.end) continue;
    out.push(h);
  }
  return out;
}
