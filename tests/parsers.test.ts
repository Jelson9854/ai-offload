import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";
import { chatgptParser } from "@/capture/parsers/chatgpt";
import { claudeParser } from "@/capture/parsers/claude";

const fx = (name: string) => new JSDOM(readFileSync(path.join(__dirname, "fixtures", name), "utf8")).window.document;

describe("chatgpt parser", () => {
  const r = chatgptParser.parse(fx("chatgpt-synthetic.html"));

  it("orders and labels messages, de-duplicating by message id", () => {
    expect(r.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(r.messages.map((m) => m.source_message_id)).toEqual(["u1", "a1", "u2", "a2"]);
  });

  it("reads the title", () => {
    expect(r.title).toBe("Fix my loop");
  });

  it("keeps code indentation and drops button text and language labels", () => {
    const a = r.messages[1].text;
    expect(a).toContain("while i < 10:\n    print(i)\n    i += 1");
    expect(a).not.toMatch(/Copy code|^Copy$|python\n/m);
  });

  it("keeps line breaks in user text", () => {
    expect(r.messages[0].text).toBe("Why does my loop never stop?\nit prints forever");
  });

  it("replaces images with a placeholder", () => {
    expect(r.messages[2].text).toContain("[Image]");
    expect(r.messages[2].placeholders).toEqual(["image"]);
  });

  it("normalizes non-breaking spaces", () => {
    expect(r.messages[3].text).toBe("Thanks! That shows the same bug.");
  });

  it("does not treat the Log in button as content", () => {
    expect(JSON.stringify(r)).not.toContain("Log in");
  });
});

describe("claude parser", () => {
  const r = claudeParser.parse(fx("claude-synthetic.html"));

  it("orders and labels messages", () => {
    expect(r.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });

  it("never includes the sharer's name", () => {
    expect(JSON.stringify(r)).not.toContain("Testperson");
    expect(JSON.stringify(r)).not.toContain("Shared by");
  });

  it("strips screen-reader labels", () => {
    expect(r.messages[0].text.startsWith("Can you help")).toBe(true);
    expect(r.messages[2].text).toBe("thanks");
  });

  it("keeps leading whitespace on a line", () => {
    expect(r.messages[0].text).toBe("Can you help me tighten my thesis?\n\n  It is about rivers.");
  });

  it("replaces tool activity with [Tool] and drops its content", () => {
    expect(r.messages[1].text).toContain("[Tool]");
    expect(r.messages[1].text).not.toContain("Searched the web");
    expect(r.messages[1].placeholders).toEqual(["tool"]);
  });

  it("reads the title", () => {
    expect(r.title).toBe("Essay thesis help");
  });
});

// Any real fixtures saved by the spike are parsed as a smoke test.
describe("live fixtures (if any)", () => {
  const dir = path.join(__dirname, "fixtures");
  const live = readdirSync(dir).filter((f) => f.includes("-live-"));
  it.each(live.length ? live : ["(none)"])("%s parses to at least one message", (f) => {
    if (f === "(none)") return;
    const p = f.startsWith("chatgpt") ? chatgptParser : claudeParser;
    expect(p.parse(fx(f)).messages.length).toBeGreaterThan(0);
  });
});
