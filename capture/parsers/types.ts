import type { LinkProvider } from "@/lib/urls";
import type { ParsedMessage } from "@/lib/conversation";

export interface ParseResult {
  title: string | null;
  messages: ParsedMessage[];
}

/** One module per provider, behind one interface (README 4.3). */
export interface ProviderParser {
  provider: LinkProvider;
  version: string;
  /** CSS selector that matches at least one message once the page has rendered. */
  messageSelector: string;
  parse(doc: Document): ParseResult;
}
