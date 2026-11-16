import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { splitPaste, toMessages, type Boundary } from "@/lib/paste/split";

const sample = readFileSync(path.join(__dirname, "fixtures", "copilot-paste.txt"), "utf8").replace(/\n/g, "\r\n");

describe("paste splitter (Copilot format)", () => {
  const r = splitPaste(sample);

  it("detects the doubled-name marker despite colons and CRLF", () => {
    expect(r.mode).toBe("marker");
    expect(r.assistantName).toBe("Study Buddy");
  });

  it("does not treat a doubled '}' as a marker", () => {
    expect(r.candidates.map((c) => c.name)).not.toContain("}");
  });

  it("removes marker lines from content", () => {
    expect(r.lines.some((l) => l.startsWith("Study Buddy"))).toBe(false);
  });

  it("splits into the right turns after the student's clicks", () => {
    // Pre-selected guess is the last line of each chunk. In chunk 1 the student's
    // message is two lines, so the student clicks "Can you help me..." instead.
    const clickLine = r.lines.indexOf("Can you help me with the results section?");
    const bs: Boundary[] = r.boundaries.map((b) =>
      b.role === "user" && r.lines[b.line] === "I measured oxygen bubbles at three light levels" ? { ...b, line: clickLine } : b,
    );
    // The final chunk has no student message after it: the guess there is removed.
    const lastAssistant = Math.max(...bs.filter((b) => b.role === "assistant").map((b) => b.line));
    const final = bs.filter((b) => !(b.role === "user" && b.line > lastAssistant));
    const msgs = toMessages(r.lines, final);
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant"]);
    expect(msgs[2].text).toBe("Can you help me with the results section?\nI measured oxygen bubbles at three light levels");
    expect(msgs[4].text).toBe("Thanks");
    expect(msgs[5].text).toBe("You're welcome. Good luck!");
  });

  it("falls back to manual mode with a single turn", () => {
    const one = splitPaste("hi\nCopilot\nCopilot:\nhello there");
    expect(one.mode).toBe("manual");
    expect(one.candidates[0]).toEqual({ name: "Copilot", count: 1 });
    // Student can confirm the name explicitly.
    expect(splitPaste("hi\nCopilot\nCopilot:\nhello there", "Copilot").mode).toBe("marker");
  });

  it("falls back to manual mode when there are no markers", () => {
    expect(splitPaste("just\nsome\ntext").mode).toBe("manual");
  });
});
