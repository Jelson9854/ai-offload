// Drizzle schema (README section 5). Plain text/integer columns only, so it ports
// to Postgres by switching to drizzle-orm/pg-core. JSON is stored as text.
import { sqliteTable, text, integer, uniqueIndex, index } from "drizzle-orm/sqlite-core";

const ts = (name: string) => integer(name); // epoch milliseconds

export const participants = sqliteTable("participants", {
  id: text("id").primaryKey(),
  participantCode: text("participant_code").notNull().unique(),
  createdAt: ts("created_at").notNull(),
});

export const consents = sqliteTable("consents", {
  id: text("id").primaryKey(),
  participantId: text("participant_id").notNull(),
  consentVersion: text("consent_version").notNull(),
  agreedAt: ts("agreed_at").notNull(),
});

export const submissions = sqliteTable(
  "submissions",
  {
    id: text("id").primaryKey(),
    participantId: text("participant_id").notNull(),
    course: text("course").notNull(),
    status: text("status", { enum: ["draft", "finalized", "abandoned"] }).notNull(),
    startedAt: ts("started_at").notNull(),
    finalizedAt: ts("finalized_at"),
    tzOffsetMinutes: integer("tz_offset_minutes"),
    conversationConfirmedAt: ts("conversation_confirmed_at"),
    completionCode: text("completion_code"),
    duplicateFlag: text("duplicate_flag"),
  },
  // One submission per participant per course (prototype). Change this index to
  // (participant_id, course, assignment) when assignment numbers return.
  (t) => [uniqueIndex("submissions_participant_course").on(t.participantId, t.course)],
);

export const surveyResponses = sqliteTable(
  "survey_responses",
  {
    id: text("id").primaryKey(),
    participantId: text("participant_id").notNull(),
    // "" for participant-level pages (demographics). Not NULL, so the unique index works on SQLite.
    submissionId: text("submission_id").notNull(),
    pageId: text("page_id").notNull(),
    itemId: text("item_id").notNull(),
    value: text("value"), // JSON
    status: text("status", { enum: ["answered", "skipped", "not_shown"] }).notNull(),
    configVersion: text("config_version").notNull(),
    savedAt: ts("saved_at").notNull(),
  },
  (t) => [uniqueIndex("survey_responses_unique").on(t.participantId, t.submissionId, t.pageId, t.itemId)],
);

export const conversations = sqliteTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    submissionId: text("submission_id").notNull(),
    provider: text("provider").notNull(),
    captureMethod: text("capture_method").notNull(),
    parserVersion: text("parser_version").notNull(),
    title: text("title"),
    sourceUrlHash: text("source_url_hash"),
    contentHash: text("content_hash").notNull(),
    capturedAt: ts("captured_at").notNull(),
  },
  (t) => [index("conversations_submission").on(t.submissionId)],
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    idx: integer("idx").notNull(),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    // Displayed (redacted) text. After finalize this is the only copy.
    text: text("text").notNull(),
    sourceMessageId: text("source_message_id"),
    placeholders: text("placeholders").notNull(), // JSON array
  },
  (t) => [index("messages_conversation").on(t.conversationId)],
);

export const annotations = sqliteTable(
  "annotations",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    // "" = conversation-level box. Not NULL, so the unique index works.
    messageId: text("message_id").notNull(),
    text: text("text").notNull(),
    seq: integer("seq").notNull(),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [uniqueIndex("annotations_unique").on(t.conversationId, t.messageId)],
);

/** Pre-finalize only: ranges in raw-text coordinates. Deleted on finalize. */
export const redactions = sqliteTable(
  "redactions",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    messageId: text("message_id").notNull(),
    source: text("source", { enum: ["auto", "manual"] }).notNull(),
    category: text("category"), // auto only
    start: integer("start").notNull(),
    end: integer("end").notNull(),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("redactions_message").on(t.messageId)],
);

export const redactionCounts = sqliteTable("redaction_counts", {
  conversationId: text("conversation_id").notNull(),
  source: text("source", { enum: ["auto", "manual"] }).notNull(),
  count: integer("count").notNull(),
});

export const autoRedactionLog = sqliteTable("auto_redaction_log", {
  conversationId: text("conversation_id").notNull(),
  category: text("category").notNull(),
  count: integer("count").notNull(),
});

/** Temporary unredacted capture: {messages: [{id, text}]}. Deleted on finalize/abandon. */
export const rawSnapshots = sqliteTable("raw_snapshots", {
  conversationId: text("conversation_id").primaryKey(),
  payload: text("payload").notNull(),
  expiresAt: ts("expires_at").notNull(),
});

export const captureJobs = sqliteTable(
  "capture_jobs",
  {
    id: text("id").primaryKey(),
    submissionId: text("submission_id").notNull(),
    url: text("url"), // cleared on finalize
    urlHash: text("url_hash").notNull(),
    provider: text("provider").notNull(),
    status: text("status", { enum: ["queued", "running", "done", "failed"] }).notNull(),
    failureCode: text("failure_code"),
    failureReason: text("failure_reason"),
    attempts: integer("attempts").notNull(),
    createdAt: ts("created_at").notNull(),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
  },
  (t) => [index("capture_jobs_status").on(t.status), index("capture_jobs_submission").on(t.submissionId)],
);
