// Headless capture. Imported ONLY by the worker and scripts, never by Next.js app code.
import { chromium, type Browser, type Page } from "playwright";
import { JSDOM, VirtualConsole } from "jsdom";
import { isExpectedFinalUrl, type LinkProvider } from "@/lib/urls";
import { parsers } from "./parsers";
import type { ParseResult } from "./parsers/types";

export type FailureCode = "restricted" | "signin" | "challenge" | "timeout" | "no_messages" | "navigation" | "error";

export type CaptureOutcome =
  | { ok: true; parserVersion: string; result: ParseResult; html: string }
  | { ok: false; code: FailureCode; detail: string };

const HARD_TIMEOUT_MS = 15_000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const PROVIDER_HOSTS: Record<LinkProvider, string[]> = {
  chatgpt: ["chatgpt.com"],
  claude: ["claude.ai"],
};

let shared: Browser | null = null;

/** One shared browser for the process; a fresh context per job (README 15.1). */
export async function getBrowser(headed = false): Promise<Browser> {
  if (shared && shared.isConnected()) return shared;
  shared = await chromium.launch({ headless: !headed });
  return shared;
}

export async function closeBrowser() {
  await shared?.close().catch(() => {});
  shared = null;
}

export async function captureShareLink(provider: LinkProvider, url: string, opts: { headed?: boolean } = {}): Promise<CaptureOutcome> {
  const parser = parsers[provider];
  const browser = await getBrowser(opts.headed);
  const context = await browser.newContext({
    userAgent: USER_AGENT,
    viewport: { width: 1366, height: 900 },
    locale: "en-US",
  });
  try {
    const page = await context.newPage();
    // Abort top-level navigations to hosts outside the provider's domain. Subresources
    // (CDNs, fonts) are requested by the provider's own page and are allowed.
    const allowed = PROVIDER_HOSTS[provider];
    await page.route("**/*", (route) => {
      const req = route.request();
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) {
        const host = new URL(req.url()).hostname;
        if (!allowed.includes(host)) return route.abort("blockedbyclient");
      }
      return route.continue();
    });

    const deadline = Date.now() + HARD_TIMEOUT_MS;
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: HARD_TIMEOUT_MS });
    } catch (e) {
      // An aborted off-host redirect lands here (e.g. a sign-in page on another domain).
      return { ok: false, code: "signin", detail: `navigation failed: ${(e as Error).message.split("\n")[0]}` };
    }

    // Wait for messages to appear OR a redirect off the share page, whichever comes
    // first, so sign-in walls fail fast. Never wait for networkidle: chat sites keep
    // connections open (README 15.1).
    const timeout = Math.max(1000, deadline - Date.now());
    const first = await Promise.race([
      page
        .waitForSelector(parser.messageSelector, { timeout })
        .then(() => "messages" as const)
        .catch(() => "timeout" as const),
      page
        .waitForURL((u) => !isExpectedFinalUrl(provider, u.toString()).ok, { timeout, waitUntil: "commit" })
        .then(() => "left" as const)
        .catch(() => "timeout" as const),
    ]);
    const appeared = first === "messages";

    const wall = classifyWall(provider, page.url());
    if (wall) return wall;
    if (await looksLikeChallenge(page)) return { ok: false, code: "challenge", detail: "bot challenge page" };
    if (!appeared) return { ok: false, code: "timeout", detail: "no messages rendered within the time limit" };

    await settle(page, parser.messageSelector, deadline);

    const wallAfter = classifyWall(provider, page.url());
    if (wallAfter) return wallAfter;

    // Class names are often atomic/hashed, so tag elements whose COMPUTED white-space
    // preserves line breaks; the parser reads the tag instead of guessing from classes.
    await page.evaluate(`(() => {
      for (const el of document.querySelectorAll("${parser.messageSelector.replace(/"/g, '\\"')}")) {
        for (const n of [el, ...el.querySelectorAll("*")]) {
          const ws = getComputedStyle(n).whiteSpace;
          if (ws.startsWith("pre") || ws === "break-spaces") n.setAttribute("data-aio-ws", "");
        }
      }
    })()`);
    const html = await page.content();
    // Silence jsdom's CSS parse errors on provider stylesheets.
    const dom = new JSDOM(html, { virtualConsole: new VirtualConsole() });
    const result = parser.parse(dom.window.document);
    dom.window.close();
    if (result.messages.length === 0) return { ok: false, code: "no_messages", detail: "page rendered but no messages were found" };
    return { ok: true, parserVersion: parser.version, result, html };
  } catch (e) {
    return { ok: false, code: "error", detail: (e as Error).message.split("\n")[0] };
  } finally {
    await context.close().catch(() => {});
  }
}

/** Walls are detected by final URL only, never by page text ("Log in" buttons exist on valid pages). */
function classifyWall(provider: LinkProvider, finalUrl: string): CaptureOutcome | null {
  const check = isExpectedFinalUrl(provider, finalUrl);
  if (check.ok) return null;
  if (provider === "claude" && check.reason === "login_redirect") {
    return { ok: false, code: "restricted", detail: "Claude link is invite-only (redirected to login)" };
  }
  return { ok: false, code: "signin", detail: check.reason ?? "unexpected final url" };
}

async function looksLikeChallenge(page: Page): Promise<boolean> {
  const title = (await page.title().catch(() => "")).toLowerCase();
  if (title.includes("just a moment") || title.includes("attention required")) return true;
  const n = await page.locator("#challenge-form, #cf-challenge-running, iframe[src*='challenges.cloudflare.com']").count().catch(() => 0);
  return n > 0;
}

/** Scroll bottom/top until the message count is unchanged across two checks, or the deadline passes. */
async function settle(page: Page, selector: string, deadline: number) {
  let last = -1;
  let stable = 0;
  while (Date.now() < deadline && stable < 2) {
    await page.evaluate("window.scrollTo(0, document.body.scrollHeight)").catch(() => {});
    await page.waitForTimeout(500);
    await page.evaluate("window.scrollTo(0, 0)").catch(() => {});
    await page.waitForTimeout(500);
    const n = await page.locator(selector).count();
    stable = n === last ? stable + 1 : 0;
    last = n;
  }
}
