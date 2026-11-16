# Phase 1 draft: status and how to run

Phase 1 = README build order steps 1–10 (everything except phase 2 file upload). The spec is in [README.md](README.md); this file covers what's built, how to run it, and what's left.

Status as of 2026-11-16: **all of steps 1–10 are drafted.** Typecheck is clean, 30 unit tests pass, and an end-to-end browser smoke test of the paste path passes.

## Running it

Requires Node 22+.

```bash
npm install
npx playwright install chromium     # browser for headless capture (add --with-deps on Linux)
cp .env.example .env.local          # set SESSION_SECRET and ADMIN_SECRET

# two terminals:
npm run dev                         # web app, http://localhost:3000
npm run worker                      # capture worker (add -- --headed to watch the browser)
```

The SQLite database (`data.db`) and its tables are created automatically on first use.

1. Go to `/admin`, sign in with `ADMIN_SECRET` (dev default: `admin`), and generate participant codes.
2. Go to `/` and enter a code.

### Other commands

| Command | What it does |
|---|---|
| `npm test` | Unit tests: parsers (against fixtures), redaction, paste splitting |
| `npm run typecheck` | TypeScript check |
| `npm run spike -- <share-url> [...] [--headed] [--save-fixture]` | **Build step 1.** Captures real share links on this machine and prints the normalized conversation. `--save-fixture` saves the page to `tests/fixtures/` for parser tests. |
| `npm run smoke -- http://localhost:3000` | End-to-end browser test of the paste path, plus database checks. Needs a fresh DB and the same `DATABASE_PATH`/`ADMIN_SECRET` as the server; see the header of `scripts/e2e-smoke.ts`. |
| `npx drizzle-kit generate` | After editing `lib/db/schema.ts`, generates a new SQL migration. |

## Where things are

| Path | Contents |
|---|---|
| `capture/headless.ts` | Playwright capture: allowlist, sign-in-wall and challenge detection, settle/scroll loop, 15 s hard timeout. Imported only by the worker and scripts. |
| `capture/parsers/` | One module per provider (`chatgpt.ts`, `claude.ts`) behind one interface; `text.ts` is the DOM-to-text walker |
| `worker/index.ts` | Polls `capture_jobs`, one job at a time; retries stale jobs once; hourly cleanup of abandoned drafts |
| `lib/store.ts` | All database operations (shared by the app and the worker) |
| `lib/db/` | Drizzle schema, generated migrations, client (WAL mode, busy timeout, single client on `globalThis`) |
| `lib/redact/` | Automated redaction patterns; redaction ranges and display/raw offset mapping |
| `lib/paste/split.ts` | Doubled-name marker detection and turn splitting |
| `lib/flow.ts` | Fixed participant flow and per-page guards |
| `surveys/*.json`, `config/study.json` | Survey pages, courses, consent text, retention period |
| `app/` | Pages and API routes |

## Decisions made while building (worth a look)

- **Parsers read the rendered HTML with jsdom, not `innerText`.** The worker takes `page.content()` and parses it with the same code the fixture tests use, so tests and live capture share one code path. The walker approximates `innerText`: block elements break lines, `<pre>` and `whitespace-pre*` elements keep exact whitespace.
- **Redaction is stored as ranges over the raw text until finalize.** The displayed text is derived from raw text plus ranges, so undo works after a reload (README 15.5). Finalize bakes in the text and deletes the raw snapshot and the ranges. The smoke test confirms a redacted phrase is nowhere in the database afterward.
- **Course comes from the demographics answer.** The submission is keyed on (participant, course). Changing the course answer after submitting would start a new submission.
- **Paste is offered directly on the submit screen** ("My tool doesn't make public links"). Click-to-mark happens there; the `/fixup` page handles failed captures.
- **Participant codes** are 16 characters from Crockford base32 (`XXXX-XXXX-XXXX-XXXX`), issued from `/admin`. Entry is case- and separator-insensitive and rate-limited to 10 per minute per IP.
- **Production mode refuses to run without `SESSION_SECRET` and `ADMIN_SECRET`.**
- Pinned versions: `better-sqlite3@11` (v13 segfaulted on this Windows/Node 22 machine) and `typescript@5` (Next 15 can't load its config with TS 7).

## Not verified yet

1. **Capture of a real share link (README open question 1).** The spike reached chatgpt.com and claude.ai headless from this machine, and bad links failed correctly (ChatGPT → `signin`, Claude → `restricted`, both in under 2 s). It has **not** been run against a real conversation, because there was no share link to test with. Next step: `npm run spike -- <real chatgpt link> <real claude public link> --save-fixture`, then check the output and commit the fixtures (after checking them for personal info).
2. The parser fixtures in `tests/fixtures/*-synthetic.html` are **synthetic**, built from the selectors in README 4.3. Real pages may differ, especially in how ChatGPT marks images and files.
3. The headless link path end to end (submit link → worker → annotate) was not run in the browser smoke test, which only covers paste. The worker logic is covered by the same `storeConversation` path the paste test uses.

## Still to do / open

- README section 16 open questions are unchanged. AILS, achievement-goal, and full ownership items are placeholders (tagged in the UI).
- Phase 2 (file upload for Claude Code / VS Code Copilot Chat) is not started.
- No screenshots in the per-tool instructions yet.
- Connect to GitHub (planned for 2026-11-17): `git remote add origin <url> && git push -u origin main`.
