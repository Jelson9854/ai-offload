// Data services shared by API routes, server components and the worker.
// No Next.js imports here: the worker uses this too.
import { and, eq, inArray, lt, ne, or, sql } from "drizzle-orm";
import { getDb, getSqlite, schema as s } from "./db/client";
import { uuid, newCompletionCode } from "./ids";
import { contentHash, normalizeText } from "./normalize";
import { findAutoRedactions } from "./redact/auto";
import { buildSegments, displayText, displayToRaw, type RedactionRange } from "./redact/apply";
import type { CaptureMethod, ParsedMessage, Provider } from "./conversation";
import { STUDY, courseById, getPage, pageScope, isShown, type Answer } from "./survey/config";

const now = () => Date.now();
const DAY = 24 * 60 * 60 * 1000;

export class FinalizedError extends Error {
  constructor() {
    super("This submission is already finalized and can't be changed.");
  }
}

// ---------------------------------------------------------------- participants

export function findParticipantByCode(code: string) {
  return getDb().select().from(s.participants).where(eq(s.participants.participantCode, code)).get() ?? null;
}

export function getParticipant(id: string) {
  return getDb().select().from(s.participants).where(eq(s.participants.id, id)).get() ?? null;
}

export function createParticipants(codes: string[]) {
  const db = getDb();
  const t = now();
  db.insert(s.participants)
    .values(codes.map((c) => ({ id: uuid(), participantCode: c, createdAt: t })))
    .onConflictDoNothing()
    .run();
}

export function listParticipants() {
  return getDb().select().from(s.participants).orderBy(s.participants.createdAt).all();
}

export function hasConsented(participantId: string): boolean {
  const v = STUDY.consent.version;
  return !!getDb()
    .select()
    .from(s.consents)
    .where(and(eq(s.consents.participantId, participantId), eq(s.consents.consentVersion, v)))
    .get();
}

export function recordConsent(participantId: string) {
  if (hasConsented(participantId)) return;
  getDb().insert(s.consents).values({ id: uuid(), participantId, consentVersion: STUDY.consent.version, agreedAt: now() }).run();
}

// ---------------------------------------------------------------- surveys

export function getResponses(participantId: string, submissionId: string, pageId: string) {
  const rows = getDb()
    .select()
    .from(s.surveyResponses)
    .where(
      and(
        eq(s.surveyResponses.participantId, participantId),
        eq(s.surveyResponses.submissionId, submissionId),
        eq(s.surveyResponses.pageId, pageId),
      ),
    )
    .all();
  return Object.fromEntries(rows.map((r) => [r.itemId, { value: r.value ? (JSON.parse(r.value) as Answer) : null, status: r.status }]));
}

export function saveResponses(
  participantId: string,
  submissionId: string,
  pageId: string,
  items: { itemId: string; value: Answer; status: "answered" | "skipped" | "not_shown" }[],
) {
  const page = getPage(pageId);
  if (!page) throw new Error("unknown page");
  const valid = new Set(page.items.map((i) => i.id));
  const db = getDb();
  const t = now();
  db.transaction((tx) => {
    for (const it of items) {
      if (!valid.has(it.itemId)) continue;
      tx.insert(s.surveyResponses)
        .values({
          id: uuid(),
          participantId,
          submissionId,
          pageId,
          itemId: it.itemId,
          value: it.value === null ? null : JSON.stringify(it.value),
          status: it.status,
          configVersion: page.version,
          savedAt: t,
        })
        .onConflictDoUpdate({
          target: [s.surveyResponses.participantId, s.surveyResponses.submissionId, s.surveyResponses.pageId, s.surveyResponses.itemId],
          set: { value: it.value === null ? null : JSON.stringify(it.value), status: it.status, configVersion: page.version, savedAt: t },
        })
        .run();
    }
  });
}

/**
 * A page counts as complete once Next has been clicked on it (every shown item has an
 * answered/skipped row) and every shown, required item is answered. The first condition
 * keeps all-optional pages from being skipped without ever being shown.
 */
export function isPageComplete(participantId: string, submissionId: string, pageId: string, courseType: "programming" | "writing" | null) {
  const page = getPage(pageId);
  if (!page) return true;
  const resp = getResponses(participantId, submissionId, pageId);
  return page.items
    .filter((i) => i.type !== "instruction" && isShown(i, { courseType }))
    .every((i) => !!resp[i.id] && (!i.required || resp[i.id].status === "answered"));
}

export function participantCourse(participantId: string): string | null {
  const r = getResponses(participantId, "", "demographics").course?.value;
  return r && "value" in r ? r.value : null;
}

// ---------------------------------------------------------------- submissions

export function getActiveSubmission(participantId: string) {
  const course = participantCourse(participantId);
  if (!course) return null;
  return (
    getDb()
      .select()
      .from(s.submissions)
      .where(and(eq(s.submissions.participantId, participantId), eq(s.submissions.course, course)))
      .get() ?? null
  );
}

export function getSubmission(id: string) {
  return getDb().select().from(s.submissions).where(eq(s.submissions.id, id)).get() ?? null;
}

/** Create the draft for this participant + course if it doesn't exist (unique index guards double clicks). */
export function ensureSubmission(participantId: string, tzOffsetMinutes: number | null) {
  const course = participantCourse(participantId);
  if (!course) throw new Error("course not chosen");
  getDb()
    .insert(s.submissions)
    .values({ id: uuid(), participantId, course, status: "draft", startedAt: now(), tzOffsetMinutes })
    .onConflictDoNothing()
    .run();
  return getActiveSubmission(participantId)!;
}

function assertDraft(submissionId: string) {
  const sub = getSubmission(submissionId);
  if (!sub) throw new Error("no submission");
  if (sub.status !== "draft") throw new FinalizedError();
  return sub;
}

// ---------------------------------------------------------------- capture jobs

export function enqueueCapture(submissionId: string, provider: string, url: string, urlHash: string) {
  assertDraft(submissionId);
  const db = getDb();
  db.transaction((tx) => {
    // A new link replaces any earlier job for this submission.
    tx.update(s.captureJobs)
      .set({ status: "failed", failureCode: "superseded", finishedAt: now() })
      .where(and(eq(s.captureJobs.submissionId, submissionId), inArray(s.captureJobs.status, ["queued", "running"])))
      .run();
    tx.insert(s.captureJobs)
      .values({ id: uuid(), submissionId, url, urlHash, provider, status: "queued", attempts: 0, createdAt: now() })
      .run();
  });
}

export function latestJob(submissionId: string) {
  return (
    getDb()
      .select()
      .from(s.captureJobs)
      .where(eq(s.captureJobs.submissionId, submissionId))
      .orderBy(sql`${s.captureJobs.createdAt} desc`)
      .get() ?? null
  );
}

const JOB_STALE_MS = 60_000;
const MAX_ATTEMPTS = 2;

/** Worker: atomically claim the next queued job. */
export function claimJob() {
  const sqlite = getSqlite();
  const row = sqlite
    .prepare(
      `UPDATE capture_jobs SET status='running', started_at=?, attempts=attempts+1
       WHERE id = (SELECT id FROM capture_jobs WHERE status='queued' ORDER BY created_at LIMIT 1)
       RETURNING id, submission_id, url, url_hash, provider, attempts`,
    )
    .get(now()) as { id: string; submission_id: string; url: string; url_hash: string; provider: string; attempts: number } | undefined;
  return row ?? null;
}

/** Worker: jobs stuck in "running" (crashed worker) are retried once, then failed (README 15.1). */
export function reapStaleJobs() {
  const sqlite = getSqlite();
  const cutoff = now() - JOB_STALE_MS;
  sqlite.prepare(`UPDATE capture_jobs SET status='queued' WHERE status='running' AND started_at < ? AND attempts < ?`).run(cutoff, MAX_ATTEMPTS);
  sqlite
    .prepare(
      `UPDATE capture_jobs SET status='failed', failure_code='timeout', failure_reason='worker did not finish', finished_at=?
       WHERE status='running' AND started_at < ? AND attempts >= ?`,
    )
    .run(now(), cutoff, MAX_ATTEMPTS);
}

export function finishJob(jobId: string, result: { ok: true } | { ok: false; code: string; reason: string }) {
  getDb()
    .update(s.captureJobs)
    .set(
      result.ok
        ? { status: "done", finishedAt: now(), failureCode: null, failureReason: null }
        : { status: "failed", finishedAt: now(), failureCode: result.code, failureReason: result.reason },
    )
    .where(and(eq(s.captureJobs.id, jobId), eq(s.captureJobs.status, "running")))
    .run();
}

// ---------------------------------------------------------------- conversations

export function getConversation(submissionId: string) {
  return getDb().select().from(s.conversations).where(eq(s.conversations.submissionId, submissionId)).get() ?? null;
}

export function getMessages(conversationId: string) {
  return getDb().select().from(s.messages).where(eq(s.messages.conversationId, conversationId)).orderBy(s.messages.idx).all();
}

function deleteConversation(conversationId: string) {
  const db = getDb();
  for (const t of [s.messages, s.annotations, s.redactions, s.redactionCounts, s.autoRedactionLog] as const) {
    db.delete(t).where(eq(t.conversationId, conversationId)).run();
  }
  db.delete(s.rawSnapshots).where(eq(s.rawSnapshots.conversationId, conversationId)).run();
  db.delete(s.conversations).where(eq(s.conversations.id, conversationId)).run();
}

/**
 * Store a captured conversation as a draft (README 5): normalized raw text goes to
 * raw_snapshots, the automated redaction pass becomes stored ranges, and messages
 * hold the displayed text. Replaces any earlier conversation on this submission.
 */
export function storeConversation(
  submissionId: string,
  input: {
    provider: Provider;
    captureMethod: CaptureMethod;
    parserVersion: string;
    title: string | null;
    sourceUrlHash: string | null;
    messages: ParsedMessage[];
  },
) {
  const sub = assertDraft(submissionId);
  const db = getDb();
  const t = now();
  const conversationId = uuid();
  const msgs = input.messages.map((m, i) => ({ ...m, id: uuid(), index: i, text: normalizeText(m.text) }));
  db.transaction((tx) => {
    const old = tx.select().from(s.conversations).where(eq(s.conversations.submissionId, submissionId)).all();
    for (const o of old) deleteConversation(o.id);
    tx.update(s.submissions).set({ conversationConfirmedAt: null }).where(eq(s.submissions.id, sub.id)).run();

    tx.insert(s.conversations)
      .values({
        id: conversationId,
        submissionId,
        provider: input.provider,
        captureMethod: input.captureMethod,
        parserVersion: input.parserVersion,
        title: input.title,
        sourceUrlHash: input.sourceUrlHash,
        contentHash: contentHash(msgs),
        capturedAt: t,
      })
      .run();
    tx.insert(s.rawSnapshots)
      .values({
        conversationId,
        payload: JSON.stringify({ messages: msgs.map((m) => ({ id: m.id, text: m.text })) }),
        expiresAt: t + STUDY.draftRetentionDays * DAY,
      })
      .run();
    for (const m of msgs) {
      const hits = findAutoRedactions(m.text);
      const ranges = hits.map((h) => ({ id: uuid(), ...h }));
      for (const r of ranges) {
        tx.insert(s.redactions)
          .values({ id: r.id, conversationId, messageId: m.id, source: "auto", category: r.category, start: r.start, end: r.end, createdAt: t })
          .run();
      }
      tx.insert(s.messages)
        .values({
          id: m.id,
          conversationId,
          idx: m.index,
          role: m.role,
          text: displayText(m.text, ranges),
          sourceMessageId: m.source_message_id,
          placeholders: JSON.stringify(m.placeholders),
        })
        .run();
    }
  });
  return conversationId;
}

export function confirmConversation(submissionId: string) {
  assertDraft(submissionId);
  getDb().update(s.submissions).set({ conversationConfirmedAt: now() }).where(eq(s.submissions.id, submissionId)).run();
}

// ---------------------------------------------------------------- redaction

function rawText(conversationId: string, messageId: string): string | null {
  const snap = getDb().select().from(s.rawSnapshots).where(eq(s.rawSnapshots.conversationId, conversationId)).get();
  if (!snap) return null;
  const p = JSON.parse(snap.payload) as { messages: { id: string; text: string }[] };
  return p.messages.find((m) => m.id === messageId)?.text ?? null;
}

export function getRedactions(conversationId: string) {
  return getDb().select().from(s.redactions).where(eq(s.redactions.conversationId, conversationId)).all();
}

function recomputeMessage(conversationId: string, messageId: string) {
  const raw = rawText(conversationId, messageId);
  if (raw === null) throw new Error("raw snapshot missing");
  const ranges = getDb().select().from(s.redactions).where(eq(s.redactions.messageId, messageId)).all();
  const text = displayText(raw, ranges);
  getDb().update(s.messages).set({ text }).where(eq(s.messages.id, messageId)).run();
  return { text, ranges };
}

/**
 * Student redaction (README 6.2, 15.5). Offsets are in displayed text; the server
 * checks the selected text matches before applying, and returns the new text.
 */
export function addRedaction(submissionId: string, messageId: string, dStart: number, dEnd: number, selected: string) {
  assertDraft(submissionId);
  const conv = getConversation(submissionId);
  if (!conv) throw new Error("no conversation");
  const msg = getDb()
    .select()
    .from(s.messages)
    .where(and(eq(s.messages.id, messageId), eq(s.messages.conversationId, conv.id)))
    .get();
  if (!msg) throw new Error("no such message");
  const raw = rawText(conv.id, messageId);
  if (raw === null) throw new Error("raw snapshot missing");
  const ranges = getDb().select().from(s.redactions).where(eq(s.redactions.messageId, messageId)).all();
  const disp = displayText(raw, ranges);
  if (disp.slice(dStart, dEnd) !== selected) return { ok: false as const, error: "selection_mismatch" };
  const r = displayToRaw(buildSegments(raw, ranges), dStart, dEnd);
  if (!r) return { ok: false as const, error: "empty_selection" };
  getDb()
    .insert(s.redactions)
    .values({ id: uuid(), conversationId: conv.id, messageId, source: "manual", category: null, start: r.start, end: r.end, createdAt: now() })
    .run();
  return { ok: true as const, ...messageView(conv.id, messageId) };
}

export function removeRedactions(submissionId: string, messageId: string, redactionIds: string[]) {
  assertDraft(submissionId);
  const conv = getConversation(submissionId);
  if (!conv) throw new Error("no conversation");
  getDb()
    .delete(s.redactions)
    .where(and(eq(s.redactions.conversationId, conv.id), eq(s.redactions.messageId, messageId), inArray(s.redactions.id, redactionIds)))
    .run();
  return messageView(conv.id, messageId);
}

/** Text + segments for one message, for the annotation page. */
export function messageView(conversationId: string, messageId: string) {
  const { text, ranges } = recomputeMessage(conversationId, messageId);
  const raw = rawText(conversationId, messageId)!;
  return { messageId, text, segments: publicSegments(raw, ranges) };
}

/** Segments without raw text inside markers, safe to send to the browser. */
export function publicSegments(raw: string, ranges: RedactionRange[]) {
  return buildSegments(raw, ranges).map((seg) =>
    seg.kind === "text" ? { kind: "text" as const, text: seg.text } : { kind: "marker" as const, ids: seg.ids },
  );
}

export function conversationView(conversationId: string) {
  const msgs = getMessages(conversationId);
  const snap = getDb().select().from(s.rawSnapshots).where(eq(s.rawSnapshots.conversationId, conversationId)).get();
  const raw = snap ? (JSON.parse(snap.payload) as { messages: { id: string; text: string }[] }).messages : [];
  const rawById = new Map(raw.map((m) => [m.id, m.text]));
  const ranges = getRedactions(conversationId);
  return msgs.map((m) => {
    const r = rawById.get(m.id);
    const segs = r === undefined ? [{ kind: "text" as const, text: m.text }] : publicSegments(r, ranges.filter((x) => x.messageId === m.id));
    return {
      id: m.id,
      index: m.idx,
      role: m.role,
      text: m.text,
      segments: segs,
      placeholders: JSON.parse(m.placeholders) as string[],
    };
  });
}

// ---------------------------------------------------------------- annotations

export function getAnnotations(conversationId: string) {
  return getDb().select().from(s.annotations).where(eq(s.annotations.conversationId, conversationId)).all();
}

/** Upsert; ignores saves with a lower sequence number than what's stored (README 15.4). */
export function saveAnnotation(submissionId: string, messageId: string | null, text: string, seq: number) {
  assertDraft(submissionId);
  const conv = getConversation(submissionId);
  if (!conv) throw new Error("no conversation");
  const mid = messageId ?? "";
  if (mid) {
    const ok = getDb()
      .select()
      .from(s.messages)
      .where(and(eq(s.messages.id, mid), eq(s.messages.conversationId, conv.id)))
      .get();
    if (!ok) throw new Error("no such message");
  }
  const t = now();
  getDb()
    .insert(s.annotations)
    .values({ id: uuid(), conversationId: conv.id, messageId: mid, text, seq, createdAt: t, updatedAt: t })
    .onConflictDoUpdate({
      target: [s.annotations.conversationId, s.annotations.messageId],
      set: { text, seq, updatedAt: t },
      setWhere: sql`excluded.seq > ${s.annotations.seq}`,
    })
    .run();
}

// ---------------------------------------------------------------- finalize

/**
 * Finalize (README 5, 6.2): bake displayed text, record counts, delete the raw
 * snapshot and redaction ranges, clear the share URL, flag duplicates, issue a
 * completion code. Idempotent.
 */
export function finalize(submissionId: string) {
  const db = getDb();
  return db.transaction((tx) => {
    const sub = tx.select().from(s.submissions).where(eq(s.submissions.id, submissionId)).get();
    if (!sub) throw new Error("no submission");
    if (sub.status === "finalized") return { completionCode: sub.completionCode! };
    if (sub.status !== "draft") throw new FinalizedError();
    const conv = tx.select().from(s.conversations).where(eq(s.conversations.submissionId, submissionId)).get();
    if (!conv) throw new Error("no conversation");

    // messages.text already holds the displayed text; recompute to be safe.
    const snap = tx.select().from(s.rawSnapshots).where(eq(s.rawSnapshots.conversationId, conv.id)).get();
    const ranges = tx.select().from(s.redactions).where(eq(s.redactions.conversationId, conv.id)).all();
    if (snap) {
      const raw = (JSON.parse(snap.payload) as { messages: { id: string; text: string }[] }).messages;
      for (const m of raw) {
        const text = displayText(m.text, ranges.filter((r) => r.messageId === m.id));
        tx.update(s.messages).set({ text }).where(eq(s.messages.id, m.id)).run();
      }
    }
    const auto = ranges.filter((r) => r.source === "auto");
    const manual = ranges.filter((r) => r.source === "manual");
    tx.delete(s.redactionCounts).where(eq(s.redactionCounts.conversationId, conv.id)).run();
    tx.insert(s.redactionCounts)
      .values([
        { conversationId: conv.id, source: "auto", count: auto.length },
        { conversationId: conv.id, source: "manual", count: manual.length },
      ])
      .run();
    const byCat = new Map<string, number>();
    for (const r of auto) byCat.set(r.category ?? "unknown", (byCat.get(r.category ?? "unknown") ?? 0) + 1);
    tx.delete(s.autoRedactionLog).where(eq(s.autoRedactionLog.conversationId, conv.id)).run();
    if (byCat.size) {
      tx.insert(s.autoRedactionLog)
        .values([...byCat].map(([category, count]) => ({ conversationId: conv.id, category, count })))
        .run();
    }
    tx.delete(s.redactions).where(eq(s.redactions.conversationId, conv.id)).run();
    tx.delete(s.rawSnapshots).where(eq(s.rawSnapshots.conversationId, conv.id)).run();
    tx.update(s.captureJobs).set({ url: null }).where(eq(s.captureJobs.submissionId, submissionId)).run();

    // Duplicate check: flag for manual review, never auto-reject.
    const others = tx
      .select({ id: s.conversations.id, sourceUrlHash: s.conversations.sourceUrlHash, contentHash: s.conversations.contentHash })
      .from(s.conversations)
      .innerJoin(s.submissions, eq(s.submissions.id, s.conversations.submissionId))
      .where(
        and(
          eq(s.submissions.status, "finalized"),
          ne(s.conversations.id, conv.id),
          conv.sourceUrlHash
            ? or(eq(s.conversations.sourceUrlHash, conv.sourceUrlHash), eq(s.conversations.contentHash, conv.contentHash))
            : eq(s.conversations.contentHash, conv.contentHash),
        ),
      )
      .all();
    const flag = others.length
      ? others.some((o) => conv.sourceUrlHash && o.sourceUrlHash === conv.sourceUrlHash)
        ? "same_share_link"
        : "same_content"
      : null;

    const completionCode = newCompletionCode();
    tx.update(s.submissions)
      .set({ status: "finalized", finalizedAt: now(), completionCode, duplicateFlag: flag })
      .where(eq(s.submissions.id, submissionId))
      .run();
    return { completionCode };
  });
}

/** Worker housekeeping: drafts not finalized within the retention period are deleted. */
export function abandonOldDrafts() {
  const db = getDb();
  const cutoff = now() - STUDY.draftRetentionDays * DAY;
  const old = db
    .select()
    .from(s.submissions)
    .where(and(eq(s.submissions.status, "draft"), lt(s.submissions.startedAt, cutoff)))
    .all();
  for (const sub of old) {
    db.transaction((tx) => {
      const convs = tx.select().from(s.conversations).where(eq(s.conversations.submissionId, sub.id)).all();
      for (const c of convs) deleteConversation(c.id);
      tx.delete(s.captureJobs).where(eq(s.captureJobs.submissionId, sub.id)).run();
      tx.update(s.submissions).set({ status: "abandoned" }).where(eq(s.submissions.id, sub.id)).run();
    });
  }
  return old.length;
}

// ---------------------------------------------------------------- admin / export

export function listSubmissions() {
  const db = getDb();
  const subs = db.select().from(s.submissions).orderBy(sql`${s.submissions.startedAt} desc`).all();
  return subs.map((sub) => {
    const p = getParticipant(sub.participantId);
    const conv = getConversation(sub.id);
    const job = latestJob(sub.id);
    return {
      ...sub,
      participantCode: p?.participantCode ?? "?",
      provider: conv?.provider ?? null,
      captureMethod: conv?.captureMethod ?? null,
      messageCount: conv ? getMessages(conv.id).length : 0,
      jobStatus: job?.status ?? null,
      jobFailure: job?.failureCode ?? null,
    };
  });
}

/** One JSON document per finalized submission (README 11). */
export function exportSubmission(submissionId: string) {
  const sub = getSubmission(submissionId);
  if (!sub) return null;
  const p = getParticipant(sub.participantId);
  const conv = getConversation(sub.id);
  const msgs = conv ? getMessages(conv.id) : [];
  const idxById = new Map(msgs.map((m) => [m.id, m.idx]));
  const counts = conv ? getDb().select().from(s.redactionCounts).where(eq(s.redactionCounts.conversationId, conv.id)).all() : [];
  const anns = conv ? getAnnotations(conv.id) : [];
  const survey: Record<string, Record<string, unknown>> = {};
  for (const pageId of STUDY.assignmentPages) {
    const resp = getResponses(sub.participantId, sub.id, pageId);
    survey[pageId] = Object.fromEntries(Object.entries(resp).map(([k, v]) => [k, v.status === "answered" ? v.value : { status: v.status }]));
  }
  return {
    submission_id: sub.id,
    participant_code: p?.participantCode ?? null,
    course: sub.course,
    status: sub.status,
    finalized_at: sub.finalizedAt ? new Date(sub.finalizedAt).toISOString() : null,
    tz_offset_minutes: sub.tzOffsetMinutes,
    duplicate_flag: sub.duplicateFlag,
    conversation: conv && {
      provider: conv.provider,
      capture_method: conv.captureMethod,
      parser_version: conv.parserVersion,
      captured_at: new Date(conv.capturedAt).toISOString(),
      messages: msgs.map((m) => ({ index: m.idx, role: m.role, text: m.text, placeholders: JSON.parse(m.placeholders) })),
      redactions: {
        auto: counts.find((c) => c.source === "auto")?.count ?? 0,
        manual: counts.find((c) => c.source === "manual")?.count ?? 0,
      },
    },
    annotations: anns
      .map((a) => ({ message_index: a.messageId ? idxById.get(a.messageId) ?? null : null, text: a.text }))
      .sort((a, b) => (a.message_index ?? Infinity) - (b.message_index ?? Infinity)),
    survey,
  };
}

/** Participant-level pages, exported separately so they can be joined or withheld. */
export function exportDemographics() {
  return listParticipants().map((p) => ({
    participant_code: p.participantCode,
    pages: Object.fromEntries(
      STUDY.participantPages.map((pageId) => [
        pageId,
        Object.fromEntries(Object.entries(getResponses(p.id, "", pageId)).map(([k, v]) => [k, v.status === "answered" ? v.value : { status: v.status }])),
      ]),
    ),
  }));
}

export function courseTypeFor(courseId: string | null) {
  return courseById(courseId)?.type ?? null;
}

export { pageScope };
