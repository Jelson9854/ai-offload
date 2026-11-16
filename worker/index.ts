// Capture worker: its own long-running process, started with `npm run worker`
// (never from inside Next.js, which hot-reloads — README 15.1).
import { claimJob, reapStaleJobs, finishJob, storeConversation, abandonOldDrafts } from "@/lib/store";
import { captureShareLink, closeBrowser } from "@/capture/headless";
import type { LinkProvider } from "@/lib/urls";

const POLL_MS = 1000;
const HOUSEKEEPING_MS = 60 * 60 * 1000;
const headed = process.argv.includes("--headed");

let stopping = false;
let lastHousekeeping = 0;

async function tick() {
  reapStaleJobs();
  if (Date.now() - lastHousekeeping > HOUSEKEEPING_MS) {
    lastHousekeeping = Date.now();
    const n = abandonOldDrafts();
    if (n) console.log(`[worker] abandoned ${n} old draft(s)`);
  }
  // Concurrency 1: one job at a time.
  const job = claimJob();
  if (!job) return;
  const t0 = Date.now();
  // Never log message text or URLs with content; the job id is enough.
  console.log(`[worker] job ${job.id} (${job.provider}) attempt ${job.attempts}`);
  try {
    const out = await captureShareLink(job.provider as LinkProvider, job.url, { headed });
    if (!out.ok) {
      finishJob(job.id, { ok: false, code: out.code, reason: out.detail });
      console.log(`[worker] job ${job.id} failed: ${out.code} (${Date.now() - t0} ms)`);
      return;
    }
    storeConversation(job.submission_id, {
      provider: job.provider as LinkProvider,
      captureMethod: "headless",
      parserVersion: out.parserVersion,
      title: out.result.title,
      sourceUrlHash: job.url_hash,
      messages: out.result.messages,
    });
    finishJob(job.id, { ok: true });
    console.log(`[worker] job ${job.id} done: ${out.result.messages.length} messages (${Date.now() - t0} ms)`);
  } catch (e) {
    finishJob(job.id, { ok: false, code: "error", reason: (e as Error).message.split("\n")[0] });
    console.log(`[worker] job ${job.id} error: ${(e as Error).message.split("\n")[0]}`);
  }
}

async function main() {
  console.log(`[worker] started${headed ? " (headed browser)" : ""}, polling every ${POLL_MS} ms`);
  while (!stopping) {
    try {
      await tick();
    } catch (e) {
      console.error("[worker] tick error", (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  await closeBrowser();
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    stopping = true;
  });
}

main();
