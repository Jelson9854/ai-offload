// End-to-end smoke test of the paste path, driven through a real browser.
//   1. start the app on a FRESH database:
//        DATABASE_PATH=./smoke.db ADMIN_SECRET=x SESSION_SECRET=y npm run build && npm start
//   2. run:  DATABASE_PATH=./smoke.db ADMIN_SECRET=x npm run smoke -- http://localhost:3000
// Checks the README acceptance items that don't need a live share link.
import { chromium, type Page } from "playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const BASE = process.argv[2] ?? "http://localhost:3000";
const ADMIN = process.env.ADMIN_SECRET ?? "admin";
const SECRET_PHRASE = "my dorm is Pritchard 214";

function ok(cond: unknown, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
  console.log("  ok -", msg);
}

async function fillSurveyPage(page: Page) {
  const items = page.locator(".item");
  const n = await items.count();
  for (let i = 0; i < n; i++) {
    const it = items.nth(i);
    if (await it.locator(".banner.info").count()) continue; // instruction
    const radios = it.locator("input[type=radio]");
    const boxes = it.locator("input[type=checkbox]");
    if ((await radios.count()) === 7) await radios.nth(4).check(); // likert
    else if (await radios.count()) await radios.first().check();
    else if (await boxes.count()) await boxes.first().check();
    else if (await it.locator("input[type=date]").count()) await it.locator("input[type=date]").fill("2026-11-10");
    else if (await it.locator("input[type=number]").count()) await it.locator("input[type=number]").fill("3");
    else if (await it.locator("input[type=range]").count()) await it.locator("input[type=range]").fill("30");
    else if (await it.locator("textarea").count()) await it.locator("textarea").fill("To check my understanding");
    else if (await it.locator("input[type=text]").count()) await it.locator("input[type=text]").fill("Computer Science");
  }
  await page.getByRole("button", { name: "Next" }).click();
}

let page: Page;

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  page = await ctx.newPage();

  console.log("admin: issue a participant code");
  await page.goto(`${BASE}/admin`);
  await page.fill("#secret", ADMIN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Generate codes" }).waitFor();
  const res = await page.request.post(`${BASE}/api/admin/codes`, { data: { count: 1 } });
  const code: string = (await res.json()).codes[0];
  ok(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/.test(code), `code issued (${code})`);

  console.log("participant: start, consent, demographics");
  await page.goto(BASE);
  await page.fill("#code", code.toLowerCase().replace(/-/g, " ")); // tolerant entry
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL("**/consent");
  await page.getByRole("button", { name: /agree/i }).click();
  for (const id of ["demographics", "ai_literacy", "tam"]) {
    await page.waitForURL(`**/survey/${id}`);
    await fillSurveyPage(page);
  }
  await page.waitForURL("**/submit");
  ok(true, "reached submit screen");

  console.log("submit: tool dropdown shows per-tool instructions");
  await page.selectOption("#tool", "claude");
  ok((await page.locator(".instructions").innerText()).includes("anyone with the link"), "Claude instructions shown");
  await page.selectOption("#tool", "chatgpt");
  ok((await page.locator(".instructions").innerText()).includes("chatgpt.com/share/"), "ChatGPT instructions shown");

  console.log("submit: a school Copilot link is rejected instantly");
  await page.fill("#url", "https://copilot.cloud.microsoft/chat/share/abc123");
  await page.getByRole("button", { name: "Submit link" }).click();
  await page.getByPlaceholder("Paste your conversation here").waitFor();
  ok((await page.locator("#tool").inputValue()) === "copilot_school", "copilot link -> switched to Copilot copy-paste");
  ok((await page.locator(".instructions").innerText()).includes("Scroll to the very top"), "copy-paste instructions shown");

  console.log("submit: paste a Copilot-format conversation");
  const paste = readFileSync(path.join("tests", "fixtures", "copilot-paste.txt"), "utf8").replace(
    "Thanks",
    `Thanks, ${SECRET_PHRASE}, email me at jo.student@vt.edu`,
  );
  const box = page.getByPlaceholder("Paste your conversation here");
  await box.focus();
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, paste);
  await page.getByText(/characters pasted/).waitFor();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText(/Is the assistant called “Study Buddy”/).waitFor();
  ok(true, "assistant name detected");
  await page.getByRole("button", { name: "Continue" }).click();
  // Click-to-mark: the student's message in chunk 1 starts at "Can you help me..."
  await page.locator(".line", { hasText: "Can you help me with the results section?" }).click();
  await page.getByRole("button", { name: "My message starts here" }).click();
  // Remove the wrong guess left in chunk 1 ("I measured...") so it merges into the student's message.
  await page.locator(".line", { hasText: "I measured oxygen bubbles" }).click();
  await page.getByRole("button", { name: /Remove break/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  const summary = await page.getByText(/We found \d+ messages/).innerText();
  ok(summary.includes("6 messages") && summary.includes("3 from you"), `turns split correctly (${summary.slice(0, 50)}…)`);
  await page.getByRole("button", { name: "Yes, this matches" }).click();

  console.log("assignment survey");
  for (const id of ["assignment_context", "motivation", "ownership", "ai_helpfulness"]) {
    await page.waitForURL(`**/survey/${id}`);
    await fillSurveyPage(page);
  }

  console.log("annotate");
  await page.waitForURL("**/annotate");
  await page.getByRole("button", { name: "Yes, this is my conversation" }).click();
  await page.getByText("Comment on your conversation").waitFor();
  const autoRedacted = await page.locator(".ph.redacted").count();
  ok(autoRedacted >= 1, "automated pass redacted the email");
  await page.fill("#conv-level", "Halfway through the lab report");
  await page.getByRole("button", { name: "+ Add your comment" }).first().click();
  await page.locator(".comment textarea").first().waitFor();
  await page.locator(".comment textarea").first().fill("I wanted an outline before writing.");
  await page.locator("#conv-level").click(); // blur -> save

  // Select the secret phrase and redact it.
  await page.evaluate((phrase) => {
    const el = [...document.querySelectorAll<HTMLElement>("[data-msg-text]")].find((e) => e.textContent!.includes(phrase))!;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const i = node.nodeValue!.indexOf(phrase);
      if (i >= 0) {
        const r = document.createRange();
        r.setStart(node, i);
        r.setEnd(node, i + phrase.length);
        const sel = document.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(r);
        return;
      }
    }
  }, SECRET_PHRASE);
  await page.getByRole("button", { name: "Redact" }).click();
  await page.waitForFunction((p) => !document.body.innerText.includes(p), SECRET_PHRASE);
  ok(true, "student redaction applied");

  console.log("resume: reload restores comments");
  await page.waitForTimeout(1200);
  await page.reload();
  ok((await page.locator("#conv-level").inputValue()) === "Halfway through the lab report", "conversation-level answer restored");
  ok((await page.locator(".comment textarea").first().inputValue()) === "I wanted an outline before writing.", "message comment restored");

  console.log("final");
  await page.getByRole("button", { name: "Continue to review and submit" }).click();
  await page.getByRole("button", { name: "Continue anyway" }).click(); // nudge for unannotated messages
  await page.waitForURL("**/final");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Submit" }).click();
  await page.waitForURL("**/done");
  const done = await page.locator("main").innerText();
  ok(/[0-9A-Z]{4}-[0-9A-Z]{4}/.test(done), "completion code shown");

  console.log("after finalize: writes are rejected");
  const late = await page.request.post(`${BASE}/api/annotation`, { data: { messageId: null, text: "late", seq: Date.now() * 1000 + 999 } });
  ok(late.status() === 409, "annotation write after finalize -> 409");

  console.log("database checks");
  const db = new Database(process.env.DATABASE_PATH ?? "data.db", { readonly: true });
  const conv = db
    .prepare(
      "select c.id from conversations c join submissions s on s.id = c.submission_id join participants p on p.id = s.participant_id where p.participant_code = ?",
    )
    .get(code) as { id: string };
  const count = (table: string) => (db.prepare(`select count(*) n from ${table} where conversation_id = ?`).get(conv.id) as { n: number }).n;
  ok(count("raw_snapshots") === 0, "no raw snapshot remains");
  ok(count("redactions") === 0, "no redaction ranges remain");
  // The whole-database search below assumes a fresh database (see header).
  const dump = JSON.stringify(
    db
      .prepare("select name from sqlite_master where type='table' and name not like '\\_\\_%' escape '\\'")
      .all()
      .map((t) => db.prepare(`select * from "${(t as { name: string }).name}"`).all()),
  );
  ok(!dump.includes(SECRET_PHRASE), "redacted phrase is nowhere in the database");
  ok(!dump.includes("jo.student@vt.edu"), "auto-redacted email is nowhere in the database");
  ok(dump.includes("[REDACTED]"), "stored text contains [REDACTED]");

  const exp = await (await page.request.get(`${BASE}/api/admin/export?all=1`)).json();
  const mine = exp.find((e: { participant_code: string }) => e.participant_code === code);
  ok(mine && mine.conversation.capture_method === "paste" && mine.conversation.messages.length === 6, "export has the conversation");
  ok(mine.conversation.redactions.manual === 1 && mine.conversation.redactions.auto >= 1, "export has redaction counts");
  ok(mine.annotations.some((a: { message_index: number | null }) => a.message_index === null), "export has conversation-level annotation");
  ok(Object.keys(mine.survey).join() === "assignment_context,motivation,ownership,ai_helpfulness", "export has survey pages");
  ok(mine.survey.ai_helpfulness.help_2?.status === "not_shown", "writing-only item recorded as not_shown for programming course");

  await browser.close();
  console.log("\nALL SMOKE CHECKS PASSED");
}

main().catch(async (e) => {
  console.error(e.message ?? e);
  await page?.screenshot({ path: "smoke-failure.png", fullPage: true }).catch(() => {});
  console.error("screenshot: smoke-failure.png");
  process.exit(1);
});
