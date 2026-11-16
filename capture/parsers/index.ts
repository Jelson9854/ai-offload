import type { LinkProvider } from "@/lib/urls";
import { chatgptParser } from "./chatgpt";
import { claudeParser } from "./claude";
import type { ProviderParser } from "./types";

export const parsers: Record<LinkProvider, ProviderParser> = {
  chatgpt: chatgptParser,
  claude: claudeParser,
};
