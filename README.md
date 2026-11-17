# AI Homework Log Submission System — Prototype Spec

This README is the build brief for the first draft of the site. It records every design decision made so far, what was tested, what is still unknown, and the order to build things in. Where something is undecided it is marked **OPEN** and collected in section 16. Section 15 lists bugs that are likely to appear early, with fixes to build in from the start.

Status of this document: design agreed in discussion on 2026-11-16. Nothing is built yet.

## Running it on a new machine

The code is on GitHub at <https://github.com/Jelson9854/ai-offload>. You need Node.js 22 and git.

**First time on a machine:**

```sh
git clone https://github.com/Jelson9854/ai-offload.git
cd ai-offload
npm install
npx playwright install chromium
npm run dev
```

Then open <http://localhost:3000>.

- **Link capture** needs a second terminal running `npm run worker`. Without it, submitted share links wait forever and never load. Copy-paste works without the worker.
- **Participant codes.** The database (`data.db`) stays on each machine and isn't uploaded to GitHub, so a new machine starts with an empty one. Go to <http://localhost:3000/admin> (the password in dev is `admin`) and generate codes there.
- **Settings (optional in dev).** Copy `.env.example` to `.env` to set secrets or the database path. `.env` is never uploaded.

**Each work session:**

- Before starting: `git pull`
- When done: `git add -A`, then `git commit -m "what changed"`, then `git push`

**If the site breaks with odd errors after switching machines or pulling:** stop `npm run dev`, delete the `.next` folder, and run `npm run dev` again. If `npm install` changed anything, rerun it first.

**Checks:** `npm test` runs the unit tests, and `npm run typecheck` checks types. `PROGRESS.md` has build status and what isn't verified yet.

---

## 1. What this is

A web app for a research study on how students use AI on homework. A student:

1. consents,
2. fills in demographics (once),
3. submits one AI conversation they used on an assignment,
4. answers a survey about that assignment,
5. sees the conversation re-rendered and annotates their own messages with free-text reflections (self-annotation, metacognitive),
6. redacts anything they don't want to share, and submits.

The study will run across multiple classes (programming and writing courses). The research value is in the annotations and survey answers attached to real conversations.

### Prototype scope

The prototype will likely be used only by lab members for one test. Build for that.

| In scope | Out of scope for now |
|---|---|
| One conversation per submission | Multiple conversations per submission (but see data model, section 5) |
| Participant code instead of accounts | Accounts, login, passwords |
| ChatGPT and Claude share links via headless browser | Browser extension |
| Copy-paste capture with click-to-mark turns | Automatic turn splitting from clipboard HTML (later improvement) |
| File upload for Claude Code and VS Code Copilot Chat (phase 2) | Inline code completion capture (not possible; accepted loss) |
| Plain-text re-render | Markdown rendering, syntax highlighting |
| Free-text annotation on whole messages | Codebooks, text-range annotation |
| Survey pages defined in config | Assignment number field (removed for the demo) |
| Minimal admin export | Payment handling (done outside the app) |

IRB/FERPA: being handled separately by the research team. The consent page uses placeholder text until the determination is finished. Do not block the build on it.

---

## 2. Participant flow

```
Consent -> Demographics -> Submit conversation -> Assignment survey -> Annotate + redact -> Final confirm -> Done
```

Rules:

- **Order is fixed** as above.
- **Capture runs in the background.** The fetch/parse job starts the moment the student submits a link, and runs while they answer the survey.
- **Fail fast.** If the link is invalid or hits a sign-in page, tell the student as soon as the job knows, with a banner on whatever page they are on, and send them to the fallback (section 4.4). Never let them reach annotation with an empty conversation.
- **Autosave everything.** Survey answers save per page. Each annotation saves when written. A student who closes the tab can resume with their participant code.
- **Demographics are asked once per participant.** If a returning participant code already has demographics, skip that page.
- **One submission per participant per assignment.** For the prototype there is no assignment number, so enforce one submission per participant per course, and make the constraint easy to change.

---

## 3. Stack

- **Next.js with TypeScript** (confirmed; the lead developer knows it). One app for pages and API routes.
- **Playwright with Chromium** for the headless capture, run in a **separate Node worker process**, not inside a Next.js route (see section 15.1).
- **SQLite for the prototype**, through an ORM, with a schema that ports to Postgres unchanged.
- **A simple jobs table** polled by the worker for capture jobs. No external queue needed.
- **Survey definitions in JSON config files**, not hard-coded in components (section 7).
- **Hosting:** a long-running machine (lab machine or VM). Not a serverless platform, because the headless browser needs a persistent process.

Desktop-first. Mobile layout is not a goal for the prototype.

---

## 4. Conversation capture

### 4.1 Summary of what was tested (2026-11-16)

Tests were run by loading real share links in a normal, signed-out desktop browser, and with a plain HTTP fetch.

| Source | Plain HTTP fetch | Signed-out real browser | Capture method to build |
|---|---|---|---|
| ChatGPT share link (`chatgpt.com/share/...`) | Metadata only, no messages | Full conversation rendered | Headless browser |
| Claude **public** share link (`claude.ai/share/...`) | App shell only, no messages | Full conversation rendered | Headless browser |
| Claude share link, **invite-only** mode | App shell only | Redirects to `claude.ai/login?returnTo=...` | Reject with instructions to create a public link |
| Microsoft Copilot, school/work (`copilot.cloud.microsoft/chat/share/...`) | Not testable | Redirects to `login.microsoftonline.com` | Copy-paste |
| Gemini | Not tested | Not tested | Copy-paste until tested |
| Consumer Copilot (`copilot.microsoft.com`) | Not tested | Not tested | Copy-paste until tested |

**What is NOT yet proven:** the browser tests ran on a home/campus network in a normal browser. A headless browser on a cloud server is what bot protection targets, and that has not been tested. Treat "headless capture works from our server" as the first thing to verify (section 14, step 1). For the lab prototype, running the app on a lab machine is an acceptable way around this.

A plain HTTP fetch is not enough for any source. A real browser engine is required.

### 4.2 Headless capture: general rules

- **Allowlist URLs.** Only fetch URLs matching known patterns (`https://chatgpt.com/share/<id>`, `https://claude.ai/share/<id>`). Reject everything else before any network request. Never fetch arbitrary user-supplied URLs.
- **Detect the provider from the URL.** No source dropdown for links.
- **Detect sign-in walls.** After navigation, treat any of these as failure: final URL is on a different host or a login path (`/login`, `/auth`, `login.microsoftonline.com`); zero messages found after waiting for the page to settle.
- **Do not attempt to get past bot challenges or CAPTCHAs.** If a challenge page appears, record it as a failure reason and send the student to the fallback.
- **Timeouts.** Give the page a bounded time to render (around 15 seconds), then fail.
- **Snapshot once.** Capture at submission time. Students may delete their share link afterwards; that must not matter.
- **Record** capture method, provider, parser version, capture time, and failure reason if any.

### 4.3 Provider parsers

Selectors below were observed on 2026-11-16. They will change without notice, so:

- keep each provider parser in its own module behind one interface (`parse(page) -> Conversation`),
- save HTML fixtures of real share pages and write parser tests against them,
- version each parser and store the version with every submission.

**ChatGPT**

- Each message is an element with `data-message-author-role` = `user` or `assistant`, and a `data-message-id`.
- Read text with `innerText` of that element.
- The conversation is also present as embedded data in a `window.__reactRouterContext` stream script. It is an encoded format; use the DOM for the prototype.
- The model name was not present on the message elements in the test.
- The page renders while signed out. The header contains a "Log in" button; do not mistake that for a sign-in wall.
- Page title is `ChatGPT - <conversation title>`.

**Claude (public links only)**

- Student messages: `[data-testid="user-message"]`. Assistant messages: `[data-testid="assistant-message"]` (text content in `.font-claude-response`).
- Tool activity appears as `[data-testid="tool-status-pill"]`. Replace with a `[Tool]` placeholder, do not capture tool content.
- **Strip the header.** The page shows "Shared by <name>. This is a copy of a chat between Claude and <name>..." The sharer's name must never be stored.
- The page text includes screen-reader labels such as "You said:". Strip them from message text.
- Invite-only links redirect to `/login?returnTo=...`. On that redirect, tell the student: "This link is restricted. Open the chat, click Share, choose the public link option, and paste the new link." Team/Enterprise accounts cannot create public links; send those students to copy-paste.

**Microsoft Copilot (school/work)**

- Share links are behind Microsoft sign-in. Do not attempt headless capture. If a `copilot.cloud.microsoft` link is pasted, respond immediately with the copy-paste instructions.

### 4.4 Fallback: copy-paste with click-to-mark

This is the capture method for school Copilot and the fallback for anything that fails headless capture.

**Student steps (show as instructions):**

1. Open the conversation and scroll to the very top so all messages load.
2. Select the whole conversation and copy it.
3. Paste into the box.

**What a real Copilot paste looks like** (from a tested sample, structure only):

```
<student's first message>
<Assistant Name>
<Assistant Name>:
<assistant reply, many lines, headings and lists flattened>
<student's next message, possibly several lines, NO marker>
<Assistant Name>
<Assistant Name>
<assistant reply ...>
```

Findings from that sample:

- **Assistant turns are marked** by the assistant's name on two consecutive lines (the second sometimes ends with a colon). This is a reliable split point.
- **Student turns have no marker.** They begin on the line directly after the assistant's last line.
- **The assistant name varies** (custom agents have their own name; a default chat presumably says "Copilot"). Detect the doubled-line pattern, not a fixed string.
- Formatting is flattened: headings become plain lines, numbered lists lose numbers. Acceptable.
- The paste contained no menu or sidebar text.

**Parsing and confirmation UI:**

1. Split the paste at each doubled-name marker. Everything from a marker to the next marker is one chunk: an assistant reply followed by the student's next message.
2. Text before the first marker is the student's first message.
3. For each chunk, show the lines and ask the student to **click the first line of their own message**. Lines above the click are the assistant's; lines from the click down are the student's. One click per turn.
4. Pre-select a best guess (the last non-indented line or lines) so the student often only confirms.
5. Let the student also merge two messages, split one, or flip a message's role, for pastes from other tools that don't follow the Copilot pattern.
6. Show a message count and ask "Does this match your conversation?" before continuing.

If no doubled-name markers are found, fall back to a manual mode: show the raw lines and let the student mark the start of every message and its role.

**Later improvement (not prototype):** read the `text/html` version of the clipboard in the paste handler. It may keep student and assistant messages in separate containers, which would remove the clicks. Untested.

Flag every pasted submission in the data (`capture_method = paste`), since pasted text can be edited before submitting and a share link cannot.

### 4.5 Phase 2: file upload for editor-based tools

Build after the link and paste paths work.

**Claude Code**

- Sessions are stored on the student's machine as JSONL under `~/.claude/projects/<project>/<session-id>.jsonl`.
- Easier instruction for students: run `/export <filename>` inside the session and upload the file.
- Transcripts are deleted after 30 days by default. Say so in the instructions.

**GitHub Copilot Chat in VS Code**

- Student opens the chat session, runs **Chat: Export Chat...** from the Command Palette, saves the JSON file, and uploads it.

**Rules for both:**

- **Parse and scrub in the browser before upload** (section 6), so file contents and secrets read by tools never reach the server.
- **Drop tool output entirely.** Keep the student's prompts and the assistant's text replies. Replace each tool call with a marker such as `[Tool: read file]`. Do not store file contents, command output, or diffs.
- Inline tab-completion is not in any export. This is an accepted loss; the survey asks about editor-tool use instead (section 7.3).

### 4.6 Normalized conversation format

Every capture path produces the same structure:

```json
{
  "provider": "chatgpt | claude | copilot | claude_code | vscode_copilot | other",
  "capture_method": "headless | paste | upload",
  "parser_version": "chatgpt-1",
  "captured_at": "ISO timestamp",
  "title": "string or null",
  "messages": [
    {
      "id": "internal uuid",
      "index": 0,
      "role": "user | assistant",
      "text": "plain text, whitespace preserved",
      "source_message_id": "provider id or null",
      "placeholders": ["image", "file", "tool"]
    }
  ]
}
```

- Images become the literal text `[Image]`. File attachments become `[File]`. Tool calls become `[Tool]` or `[Tool: <name>]`. Record the placeholder types on the message so they can be counted later.
- Preserve line breaks and leading whitespace in `text`. Code indentation must survive.
- Do not store the sharer's name, avatar, or account details from any source.

---

## 5. Data model

Model one submission to many conversations even though the prototype UI allows one, so adding more later is not a rewrite.

| Table | Key fields | Notes |
|---|---|---|
| `participants` | id, participant_code, created_at | Code is issued by the research team. No names or emails here. |
| `consents` | participant_id, consent_version, agreed_at | |
| `survey_responses` | participant_id, submission_id (null for demographics), page_id, item_id, value, saved_at | One row per item. `page_id` keeps survey pages separable later. |
| `submissions` | id, participant_id, course, status (`draft`/`finalized`/`abandoned`), started_at, finalized_at | |
| `conversations` | id, submission_id, provider, capture_method, parser_version, source_url_hash, content_hash, captured_at | Hashes are for duplicate detection. |
| `messages` | id, conversation_id, index, role, text, source_message_id, placeholders | Text is the redacted text once finalized. |
| `annotations` | id, message_id (null for conversation-level), conversation_id, text, created_at, updated_at | |
| `redaction_counts` | conversation_id, source (`auto`/`manual`), count | Counts only. Never the removed text. |
| `auto_redaction_log` | conversation_id, category, count | Category counts for the automated pass (email, key, path...). Kept out of the conversation text. |
| `raw_snapshots` | conversation_id, payload, expires_at | Temporary. See below. |
| `capture_jobs` | id, submission_id, url, status, failure_reason, attempts | |

**Storage rules:**

- Save the conversation to the backend as a `draft` as soon as it is captured. Do not hold it only in browser local storage. Local storage may be used as a UI cache.
- **Raw snapshots are temporary.** Keep the unredacted capture only until the student finalizes, then delete it and keep the redacted version only. This gives up the ability to re-parse old submissions; that trade was accepted.
- **Abandoned drafts** (not finalized within a set period, suggested 7 days) are deleted along with their raw snapshot. **OPEN:** the period.
- **Delete the share URL on finalize.** A public share link points at the unredacted original. `capture_jobs.url` is cleared when the submission is finalized; only the hash is kept. Tell the student on the Done screen that they can now delete their share link.
- Duplicate check on finalize: same `source_url_hash` or `content_hash` already finalized by anyone → flag for manual review, do not auto-reject.

---

## 6. Redaction

Two layers: an automated pass, then the student.

**Marker:** always the plain text `[REDACTED]`. Do not include what was removed or what category it was.

### 6.1 Automated pass

- Runs before the conversation is stored as a draft. For file uploads it runs in the browser before upload; for headless and paste captures it runs on the server.
- Targets things patterns catch reliably: API keys and tokens, private key blocks, email addresses, phone numbers, file paths containing a username (`/Users/<name>/`, `C:\Users\<name>\`), URLs with embedded credentials.
- Use an existing open-source secret-pattern set where possible.
- It will miss names and free-text personal details. That is expected; the student pass covers it.
- Log category counts to `auto_redaction_log` only.

### 6.2 Student redaction

- Available on the annotation page.
- **Text selection, not whole message.** The student selects any span of text in any message and clicks Redact. The span is replaced with `[REDACTED]`.
- **Real removal.** The stored text changes; the original span is not kept anywhere once the submission is finalized. Before finalizing, allow undo.
- Increment the manual redaction count.
- **Final confirm step:** a checkbox, "I have reviewed this conversation and removed anything I do not want to share," required before submit.

---

## 7. Surveys

### 7.1 General rules

- Each survey is a separate **page** with its own `page_id`, defined in a JSON config file (items, types, options, scale anchors, required flag). Rendering is generic.
- Items use template variables so wording can be generalized without editing each item: `{tool}` (default "AI") and `{task}` (default "assignments"; per-assignment items use "this assignment"). The default is "AI", not "AI tools", because a plural breaks verb agreement in items such as "{tool} makes {task} easier for me".
- Likert items are 7-point unless noted (1 = Strongly disagree, 7 = Strongly agree).
- Mark reverse-coded items in config (`"reverse": true`). Do not reverse them at collection time; store raw values.
- Items marked **PLACEHOLDER** need verbatim wording from the source paper before any real data collection. Do not invent wording for validated scales.

### 7.2 Page: demographics (once per participant)

`page_id: demographics`

| Item | Type | Options |
|---|---|---|
| Gender | single choice + self-describe + prefer not to say | |
| Year | single choice | Freshman, Sophomore, Junior, Senior, Graduate student |
| Race/ethnicity | **multi-select** + prefer not to say | |
| Major | free text | |
| Course | single choice from a configured list | |
| Is English your first language? | yes / no | |
| How often do you use AI tools for coursework? | single choice | Never, Less than monthly, Monthly, Weekly, Several times a week, Daily |

Assignment number is intentionally removed for the demo. It will return later.

`page_id: ai_literacy` — **AILS** (AI Literacy Scale, Wang et al., 12 items). **PLACEHOLDER:** insert the 12 items verbatim from the paper.

`page_id: tam` — Technology acceptance, adapted by the research team. 7-point. Items as supplied, with template variables:

Perceived usefulness
1. Using {tool} would enable me to accomplish {task} more quickly
2. Using {tool} increases my performance in {task}
3. Using {tool} increases my productivity in {task}
4. Using {tool} would enhance my effectiveness in {task}
5. {tool} makes {task} easier for me
6. I have found {tool} useful in {task}

Perceived ease of use
7. Learning to use {tool} would be easy for me
8. I find it easy to get {tool} to do what I want it to do
9. My interactions with {tool} are clear and understandable
10. I find {tool} flexible to interact with
11. It would be easy for me to become skillful at using {tool}
12. I find {tool} easy to use

Include all 12 in config with an `enabled` flag per item. **OPEN:** whether to shorten to 3–4 per subscale.

Dropped: the three "power use" items (covered by AILS). Skipped: Creativity Support Index.

### 7.3 Page: assignment survey (once per submission)

`page_id: assignment_context`. Items marked DRAFT have wording written for this spec and should be reviewed.

| Item | Type | Notes |
|---|---|---|
| When did you start this assignment relative to the deadline? | single choice | DRAFT. More than a week before / 3–7 days / 1–2 days / the day it was due / after the deadline |
| When did you finish this assignment? | date | Used with submission time to measure recall gap |
| About how many hours did you spend on it in total? | number | |
| In how many separate sittings did you work on it? | number | "Session count" |
| What was your main reason for using AI on this assignment? | free text | "Intention". DRAFT |
| How much does this assignment count toward your grade? | single choice | "Stakes". DRAFT. Not graded / small / moderate / large / don't know |
| At what points did you turn to AI? | multi-select | DRAFT. Before starting / while planning / when stuck partway / while writing or coding / to check finished work / other |
| How many separate AI chats did you use for this assignment in total? | number | Completeness measure: tells us whether the one submitted chat is all of their AI use or a slice |
| Which AI tools did you use on this assignment? | multi-select + other | ChatGPT, Claude, Gemini, Microsoft Copilot (chat), GitHub Copilot (in editor), Cursor, Claude Code, other |
| Which chat are you submitting? | instruction, not an item | Tell the student to submit the chat they used most |
| What other help did you use? | multi-select | TA or instructor, classmates, web search, textbook or notes, tutoring, none |
| How difficult was this assignment? | 7-point | |
| How confident are you in the work you submitted? | 7-point | |
| How much of the final work came from AI versus from you? | slider 0–100 | 0 = entirely me, 100 = entirely AI |

`page_id: motivation`

- **Achievement goals.** **PLACEHOLDER:** short validated scale (candidate: AGQ-R). **OPEN:** which scale.
- **Expectancy-value.** DRAFT single items, 7-point: expectancy ("I expected to do well on this assignment"), value ("This assignment was useful for what I want to learn"), cost ("This assignment required too much time and effort").

`page_id: ownership` — Psychological ownership, adapted from Van Dyne & Pierce (2004). 7-point. **PLACEHOLDER:** take the full item set from the paper and adapt "organization" to "this assignment". Draft adaptations already in use by the team:

1. I feel that this is my {task}
2. I feel that this {task} belongs to me
3. I feel a high degree of ownership towards this {task}

`page_id: ai_helpfulness` — 7-point, as supplied by the team:

1. I feel like {tool} helped me in the creation process of this assignment
2. I feel like {tool} helped me with proofreading (show for writing courses only)
3. I feel like {tool} made my work better
4. I liked using {tool} as an assistant during this assignment
5. My work would have been better without {tool} assistance (`reverse: true`)

**Parked:** a reverse-coded or explicit attention-check item for detecting careless responses. Scales may change, so it is skipped for now. Leave a config slot for it.

---

## 8. Annotation page

The core screen. Modeled on comments in a document editor.

**Layout**

- Top: instructions (section 8.1), always visible or collapsible.
- Left/main column: the conversation, one block per message, in order, with a clear visual difference between student and assistant messages.
- Right margin: comment threads aligned with the message they belong to.
- Bottom or top: one conversation-level box.

**Rendering**

- Plain text. No markdown rendering.
- `white-space: pre-wrap` so line breaks and indentation are preserved. Monospace font is acceptable for the whole transcript; at minimum, indentation must be readable for code.
- Placeholders (`[Image]`, `[File]`, `[Tool]`, `[REDACTED]`) shown as-is, visually muted.
- Long assistant messages collapsed to the first several lines with "show more".

**Annotating**

- Unit is the **whole message**. Clicking a message (or an "add comment" control on it) opens a free-text box in the margin.
- Any message can be annotated. Student messages are the focus; give them the more prominent control.
- One annotation per message, editable until finalize.
- Autosave on blur and on a short debounce.
- **Conversation-level box:** "Where were you in the assignment when you opened this chat?" Free text.
- Show progress: "You have commented on 3 of 8 of your messages."
- On submit with unannotated student messages, show a gentle prompt listing them, with "Submit anyway". **OPEN:** whether to require a minimum.

**Redaction** lives on the same page (section 6.2).

**Before annotating:** a confirmation step, "Is this your conversation? N messages found," with a link back to resubmit or fix turns.

### 8.1 Instruction text (draft)

> Below is the conversation you submitted. Click any of your messages to add a comment.
>
> For each message you sent, tell us in your own words: What were you trying to do? Why did you ask it this way? What was going on in your work at that moment? What did you do with the answer?
>
> There are no right answers. We are interested in your thinking, not in judging how you used AI.
>
> If anything in the conversation is private, select the text and click Redact to remove it permanently.

---

## 9. Screens

1. **Start** — enter participant code. Resume if a draft exists.
2. **Consent** — placeholder text, version string, agree button. Record timestamp.
3. **Demographics** — three pages: demographics, AI literacy, TAM. Skipped for returning participants.
4. **Submit conversation** — one input for a share link, plus a "My tool doesn't make public links" path to paste, plus (phase 2) file upload. Per-tool instructions shown beside the input (section 10). On submit: validate the URL pattern instantly, start the capture job, move on.
5. **Assignment survey** — pages from section 7.3. A status indicator shows the capture job state.
6. **Fix-up (conditional)** — shown if capture failed (go to paste) or the capture was a paste (click-to-mark turns).
7. **Annotate + redact** — section 8.
8. **Final confirm** — review checkbox, submit. On submit: finalize, delete raw snapshot.
9. **Done** — confirmation code the student can give the research team for payment.
10. **Admin (minimal)** — protected by a single shared secret. List submissions with status, capture method, duplicate flags; export one submission or all as JSON. Enough for the team to check submissions before paying.

---

## 10. Student instructions per tool

Show these on the submit screen. Add screenshots later.

- **ChatGPT:** open the chat, click Share, create the link, paste it here.
- **Claude (personal account):** open the chat, click Share, choose the **public link** option (not "share with specific people"), paste the link here.
- **Claude (school or team account):** public links are not available. Use copy-paste.
- **Microsoft Copilot (school account):** share links require sign-in and will not work. Scroll to the top of the chat, select the whole conversation, copy, and paste it into the box.
- **Gemini and anything else:** use copy-paste.
- **Claude Code (phase 2):** in the session, run `/export my-session.md` and upload the file. Sessions older than 30 days may already be deleted.
- **GitHub Copilot Chat in VS Code (phase 2):** open the Command Palette, run "Chat: Export Chat...", save the file, upload it.

---

## 11. Final stored output

One JSON document per finalized submission, for analysis:

```json
{
  "submission_id": "...",
  "participant_code": "...",
  "course": "...",
  "finalized_at": "...",
  "conversation": {
    "provider": "chatgpt",
    "capture_method": "headless",
    "parser_version": "chatgpt-1",
    "messages": [
      { "index": 0, "role": "user", "text": "...", "placeholders": [] },
      { "index": 1, "role": "assistant", "text": "...", "placeholders": ["image"] }
    ],
    "redactions": { "auto": 2, "manual": 1 }
  },
  "annotations": [
    { "message_index": 0, "text": "..." },
    { "message_index": null, "text": "conversation-level answer" }
  ],
  "survey": {
    "assignment_context": { "item_id": "value" },
    "motivation": {},
    "ownership": {},
    "ai_helpfulness": {}
  }
}
```

Demographics pages are exported separately, keyed by participant code, so they can be joined or withheld.

---

## 12. Integrity and payment

Payment is handled outside the app: a small flat amount per assignment per person, paid after the team checks the submission.

The app supports that by:

- one submission per participant per course (prototype),
- duplicate flags by URL hash and content hash,
- a `capture_method` flag so pasted (editable) submissions are identifiable,
- a completion code on the Done screen,
- the admin list for manual review.

Keep payment identity out of this database. The participant code is the only link.

---

## 13. Known limits (accepted)

- Inline code completions (Copilot tab-complete, Cursor) cannot be captured.
- Students choose which chat to submit; the "total chats used" item measures how partial the picture is.
- Share pages may omit uploaded files and images; placeholders mark where they were when detectable.
- Per-message timestamps are generally not available from share pages. "When in the process" comes from the student.
- Recall degrades with time; the app records the gap but cannot control it.
- Provider page structure will change. Parsers are isolated, versioned, and tested against fixtures for this reason.
- After finalize, old submissions cannot be re-parsed (raw snapshot deleted by design).

---

## 14. Build order

1. **Capture spike.** A script that takes a ChatGPT share URL and a Claude public share URL, loads each in headless Playwright on the machine that will host the app, and prints the normalized conversation. This answers the biggest unknown. If it is blocked, try a headed browser on a lab machine before anything else.
2. **Parsers + fixtures.** Save page fixtures, write the two provider parsers and the sign-in-wall detection, with tests.
3. **Data model and participant-code start/resume.**
4. **Survey engine** from JSON config, with autosave, and the demographics pages.
5. **Submit screen + capture jobs** with status polling and fail-fast banner.
6. **Annotation page** with plain-text rendering, margin comments, conversation-level box, autosave.
7. **Paste fallback** with doubled-name splitting and click-to-mark UI. Build a fixture in the format shown in 4.4.
8. **Redaction:** automated pass, selection-based student redaction, counts, final confirm, raw snapshot deletion.
9. **Assignment survey pages.**
10. **Admin list and JSON export.**
11. **Phase 2:** file upload for Claude Code and VS Code Copilot Chat with in-browser parsing and scrubbing.

### Acceptance checks for the prototype

- A ChatGPT share link and a Claude public link each produce a correctly ordered, correctly labeled conversation.
- A Claude invite-only link and a school Copilot link are rejected within seconds with the right instructions.
- A Copilot paste in the 4.4 format is split into the right number of turns after the student's clicks.
- Closing the tab mid-annotation and returning with the participant code restores all answers and comments.
- After finalize, the stored text contains `[REDACTED]` where the student redacted, and no raw snapshot remains.
- The Claude sharer-name header never appears in stored data.
- Exported JSON matches section 11.

---

## 15. Bugs likely to appear early, and fixes to build in

These are predictions from the design, not observed failures, except where marked "seen in testing".

### 15.1 Headless capture and Next.js

| Likely bug | Why it happens | Fix |
|---|---|---|
| Capture works locally, fails when deployed | Serverless hosts have no browser binary, short timeouts, and no persistent process | Run Playwright in a separate long-running Node worker that polls `capture_jobs`. Host on a real machine. |
| Build errors or huge bundles mentioning Playwright | Next.js tries to bundle it | Never import Playwright from app code. Only the worker imports it. If a route must, list it in `serverExternalPackages` and force the Node runtime. |
| "Executable doesn't exist" on first run or in Docker | Browser binary and system libraries are not installed with the npm package | Add `npx playwright install --with-deps chromium` to setup and document it. |
| Memory climbs, zombie Chromium processes | A browser launched per job and not closed on error paths | One shared browser, a fresh context per job, close the context in `finally`, cap concurrency at 1–2. |
| Every capture times out | Waiting for `networkidle`; chat sites keep connections open so it never fires | Wait for the message selector to appear, then wait until the message count is unchanged across two checks. Hard timeout at about 15 seconds. |
| Long conversations come back incomplete | Messages may load lazily as the page scrolls (not verified on share pages) | Scroll to the bottom and top in a loop until the message count stops changing. Show the count to the student for confirmation. |
| Valid ChatGPT links rejected as sign-in walls | The page header has a "Log in" button even when the chat is visible (seen in testing) | Detect walls by final URL and by zero messages found. Never by searching page text for "log in". |
| Blocked or challenged when headless | Default headless browsers identify themselves and come from server IP ranges | Use current headless mode with a normal user agent and viewport. If a challenge page still appears, fail the job and send the student to paste. Do not try to get past challenges. |
| Job stuck on "running" forever, student waits indefinitely | Worker crashed mid-job | Store `started_at`; treat jobs running longer than 60 seconds as failed. Maximum 2 attempts. The UI stops waiting after about 45 seconds and offers paste. |
| Double worker loops in development | Starting the worker from inside the Next.js server, which hot-reloads | Worker is its own script and its own terminal command. |
| Fetching an unintended host | A share URL redirects elsewhere, or the allowlist regex is loose | Validate the URL before navigating and validate the final URL after. Abort requests to hosts outside the provider's domains. |

### 15.2 Parsing and text extraction

| Likely bug | Why it happens | Fix |
|---|---|---|
| Message text contains "Copy code", "Copy", language labels, "You said:" | Buttons and screen-reader labels sit inside the message element (the "You said:" label was seen in testing on Claude) | Clone the message node, remove `button` elements and visually hidden elements, then read the text. |
| Line breaks or indentation lost | Using `textContent`, which ignores layout, or trimming each line | Use `innerText`; read `pre` blocks separately with `textContent`; never trim leading whitespace. |
| Student's name stored | Claude's "Shared by <name>" header is in the page (seen in testing) | Read only message elements, never the page body. Add a test asserting the fixture's sharer name is absent from output. |
| Mixed line endings break offsets and splitting | Windows pastes use CRLF; pages use LF; non-breaking and zero-width spaces appear | Normalize at ingest: CRLF to LF, non-breaking space to space, strip zero-width characters. Do it once, before hashing and storing. |
| Messages out of order or duplicated | Selecting nested elements that both match | Select one element type per role, de-duplicate by `source_message_id`, sort by document order. |
| Stored script runs in the browser | Rendering captured text as HTML | Always render as text nodes. Never `dangerouslySetInnerHTML`, including in the admin view. |

### 15.3 Paste fallback

| Likely bug | Why it happens | Fix |
|---|---|---|
| False split points inside a reply | Two identical consecutive lines also occur in normal text and code (`}` twice, repeated list items) | A marker must be short (under 60 characters), non-empty, and the same doubled line must recur across the paste. Pick the most frequent candidate and ask the student, "Is the assistant called X?" |
| Markers missed | Second line has a trailing colon or whitespace (seen in testing), or the chat is one turn long so nothing recurs | Compare lines after stripping trailing colon and whitespace. With a single turn, fall back to manual marking. |
| Page freezes on a large paste | A controlled React textarea re-rendering 100,000+ characters on each change | Handle the `paste` event, keep the text in a ref or state outside the textarea, and show only a preview and character count. |
| Student pastes the wrong thing | Clipboard still held something else | Show the first and last few lines and the detected turn count before proceeding. |

### 15.4 Annotation page

| Likely bug | Why it happens | Fix |
|---|---|---|
| Margin comments overlap or drift from their message | Absolutely positioned notes next to variable-height messages, made worse by "show more" | Use a two-column grid with one row per message, the comment in the same row. No absolute positioning. |
| Older text overwrites newer text | Autosave requests return out of order | Debounce, send a client sequence number with each save, and have the server ignore lower sequence numbers. |
| Last comment lost when the tab closes | Debounce had not fired | Flush on blur and on `visibilitychange`/`pagehide` using `sendBeacon`. |
| Hydration warnings, flicker on load | Reading local storage or the participant code during server render | Read browser-only state in an effect; render a stable placeholder first. |
| Student edits after finalize using the back button | Page cached by the browser | Server rejects writes to finalized submissions. Page reloads status on focus. |

### 15.5 Redaction

| Likely bug | Why it happens | Fix |
|---|---|---|
| Wrong text gets redacted | Selection offsets from the rendered page don't match the stored string (collapsed messages, placeholder elements, emoji counted as two units) | Render each message as one text container, compute offsets against that container's text, send the selected text along with the offsets, and have the server refuse if the stored substring doesn't equal it. |
| Second redaction in the same message lands in the wrong place | The first replacement shifted later offsets | Apply one redaction per request against the current stored text and return the new text. For batches, apply from the end of the string backwards. |
| Selection spans two messages or the comment column | Free selection across the layout | Accept a selection only if both ends are inside the same message; otherwise show a hint. |
| "Removed" text still exists somewhere | Raw snapshot, server logs, error reports, browser cache, the stored share URL | Never log message text. On finalize delete the raw snapshot, clear the share URL, and clear any local cache. Add a test that searches the database for a redacted string after finalize. |
| Automated pass mangles code | Hashes, UUIDs, base64 strings, and example addresses match key and email patterns | Use specific key formats, not generic "long random string" rules. Let the student undo an automated redaction before finalize (the raw snapshot still exists then). |
| Undo fails after reload | Undo state kept only in memory | Before finalize, derive the displayed text from raw snapshot plus a stored list of redactions, so undo is removing a list entry. On finalize, bake in and delete both. |

### 15.6 Surveys

| Likely bug | Why it happens | Fix |
|---|---|---|
| Ungrammatical items | Template substitution ("AI tools makes assignments easier") | Default `{tool}` to "AI". Review every rendered item once after any change to the variables. |
| Untouched slider recorded as 50 | Sliders have a default position | Store null until the student moves it; require interaction; show no thumb position initially. |
| Skipped items indistinguishable from hidden ones | Conditional items (proofreading, writing courses only) | Store an explicit status per item: answered, skipped, or not shown. |
| Old responses orphaned after editing the config | Item ids changed or reused | Item ids are permanent and never reused. Store a config version with every response. |
| Date shifts by one day | Date-only values converted through UTC | Store "when did you finish" as a plain `YYYY-MM-DD` string. Store the timezone offset of the submission separately. |
| Reverse-coded item analyzed wrong | Reversed at collection in one place and again in analysis | Store raw values only; the `reverse` flag lives in config and is applied in analysis. |

### 15.7 Data, sessions, and flow

| Likely bug | Why it happens | Fix |
|---|---|---|
| "Database is locked" errors | SQLite with the web app and worker writing at once, plus autosave bursts | Enable WAL mode and a busy timeout. Keep transactions short. Move to Postgres if it persists. |
| Too many database connections in development | Hot reload creates a new ORM client each time | Keep a single client on `globalThis`. |
| Schema features missing | Some ORMs lack JSON or enum columns on SQLite | Store JSON as text with a typed wrapper, or use Postgres from the start if this gets in the way. |
| Someone resumes another person's draft | Short or guessable participant codes; code kept in the URL | Long random codes. After entry, keep the session in an httpOnly cookie, not the URL. Rate-limit code entry. |
| Duplicate submissions | Double-clicked submit, or two tabs | Unique constraint on participant and course. Disable the button while the request is in flight. Make finalize idempotent. |
| Student reaches annotation with no conversation | Survey finished before capture, or capture failed after they moved on | The annotation route checks capture status on the server and redirects to waiting or fix-up. |
| Duplicate flag never fires for the same chat | Same link with different query strings or trailing slash; same chat re-shared under a new link | Normalize the URL before hashing. Also hash the normalized message text. |

### 15.8 Phase 2 uploads

| Likely bug | Why it happens | Fix |
|---|---|---|
| Browser tab hangs on upload | Session files can be tens of megabytes, parsed on the main thread | Parse line by line in a web worker. |
| Parser breaks on some files | `/export` produces a readable text file while the raw session file is JSONL; formats change between versions | Detect the format first. Separate parsers. Unknown formats go to the paste path. |
| File contents reach the server anyway | Scrubbing done after upload | Parse, drop tool output, and scrub in the browser. Upload only the normalized conversation. |

---

## 16. Open questions

1. Does headless capture work from the intended host, or only from a lab machine?
2. TAM: keep all 12 items or shorten to 3–4 per subscale?
3. Achievement-goal scale: which one?
4. Ownership: final Van Dyne & Pierce item set and wording for "this assignment".
5. AILS: insert verbatim items.
6. Attention/reverse-coded check: parked until scales are settled.
7. Annotation: require a minimum number of comments, or nudge only?
8. Draft retention period before abandoned drafts are deleted.
9. Course list for the demographics dropdown.
10. Gemini and consumer Copilot share links: test whether they are public.
11. Does the clipboard HTML from Copilot keep roles separate (would remove the click step)?
12. Consent text and version, pending the IRB determination.
13. How participant codes are issued and how eligibility is verified.
