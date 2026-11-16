// Normalized conversation format (README section 4.6). Every capture path produces this.

export type Provider = "chatgpt" | "claude" | "copilot" | "claude_code" | "vscode_copilot" | "other";
export type CaptureMethod = "headless" | "paste" | "upload";
export type Role = "user" | "assistant";
export type Placeholder = "image" | "file" | "tool";

export interface Message {
  id: string;
  index: number;
  role: Role;
  /** Plain text, line breaks and leading whitespace preserved. */
  text: string;
  source_message_id: string | null;
  placeholders: Placeholder[];
}

export interface Conversation {
  provider: Provider;
  capture_method: CaptureMethod;
  parser_version: string;
  captured_at: string;
  title: string | null;
  messages: Message[];
}

/** What a parser returns before ids and indexes are assigned. */
export interface ParsedMessage {
  role: Role;
  text: string;
  source_message_id: string | null;
  placeholders: Placeholder[];
}
