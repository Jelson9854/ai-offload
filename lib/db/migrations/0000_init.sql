CREATE TABLE `annotations` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`message_id` text NOT NULL,
	`text` text NOT NULL,
	`seq` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `annotations_unique` ON `annotations` (`conversation_id`,`message_id`);--> statement-breakpoint
CREATE TABLE `auto_redaction_log` (
	`conversation_id` text NOT NULL,
	`category` text NOT NULL,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `capture_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`submission_id` text NOT NULL,
	`url` text,
	`url_hash` text NOT NULL,
	`provider` text NOT NULL,
	`status` text NOT NULL,
	`failure_code` text,
	`failure_reason` text,
	`attempts` integer NOT NULL,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer
);
--> statement-breakpoint
CREATE INDEX `capture_jobs_status` ON `capture_jobs` (`status`);--> statement-breakpoint
CREATE INDEX `capture_jobs_submission` ON `capture_jobs` (`submission_id`);--> statement-breakpoint
CREATE TABLE `consents` (
	`id` text PRIMARY KEY NOT NULL,
	`participant_id` text NOT NULL,
	`consent_version` text NOT NULL,
	`agreed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`submission_id` text NOT NULL,
	`provider` text NOT NULL,
	`capture_method` text NOT NULL,
	`parser_version` text NOT NULL,
	`title` text,
	`source_url_hash` text,
	`content_hash` text NOT NULL,
	`captured_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `conversations_submission` ON `conversations` (`submission_id`);--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`idx` integer NOT NULL,
	`role` text NOT NULL,
	`text` text NOT NULL,
	`source_message_id` text,
	`placeholders` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `messages_conversation` ON `messages` (`conversation_id`);--> statement-breakpoint
CREATE TABLE `participants` (
	`id` text PRIMARY KEY NOT NULL,
	`participant_code` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `participants_participant_code_unique` ON `participants` (`participant_code`);--> statement-breakpoint
CREATE TABLE `raw_snapshots` (
	`conversation_id` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `redaction_counts` (
	`conversation_id` text NOT NULL,
	`source` text NOT NULL,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `redactions` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`message_id` text NOT NULL,
	`source` text NOT NULL,
	`category` text,
	`start` integer NOT NULL,
	`end` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `redactions_message` ON `redactions` (`message_id`);--> statement-breakpoint
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`participant_id` text NOT NULL,
	`course` text NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`finalized_at` integer,
	`tz_offset_minutes` integer,
	`conversation_confirmed_at` integer,
	`completion_code` text,
	`duplicate_flag` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `submissions_participant_course` ON `submissions` (`participant_id`,`course`);--> statement-breakpoint
CREATE TABLE `survey_responses` (
	`id` text PRIMARY KEY NOT NULL,
	`participant_id` text NOT NULL,
	`submission_id` text NOT NULL,
	`page_id` text NOT NULL,
	`item_id` text NOT NULL,
	`value` text,
	`status` text NOT NULL,
	`config_version` text NOT NULL,
	`saved_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `survey_responses_unique` ON `survey_responses` (`participant_id`,`submission_id`,`page_id`,`item_id`);