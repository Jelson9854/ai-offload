import { describe, it, expect } from "vitest";
import { findAutoRedactions } from "@/lib/redact/auto";
import { buildSegments, displayText, displayToRaw, MARKER } from "@/lib/redact/apply";

const cats = (s: string) => findAutoRedactions(s).map((h) => h.category);
const hit = (s: string) => findAutoRedactions(s).map((h) => s.slice(h.start, h.end));

describe("automated redaction", () => {
  it("catches common secrets", () => {
    expect(cats("key = sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345")).toEqual(["api_key"]);
    expect(cats("AKIAIOSFODNN7EXAMPLE")).toEqual(["api_key"]);
    expect(cats("ghp_" + "a".repeat(36))).toEqual(["api_key"]);
    expect(cats("-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----")).toEqual(["private_key"]);
  });

  it("redacts only the credentials in a URL", () => {
    expect(hit("postgres://admin:hunter2@db.local:5432/x")).toEqual(["admin:hunter2"]);
  });

  it("catches emails and phones but not example addresses", () => {
    expect(hit("mail me at jo.smith@vt.edu or 540-555-1234")).toEqual(["jo.smith@vt.edu", "540-555-1234"]);
    expect(hit("user@example.com")).toEqual([]);
  });

  it("redacts only the username in home paths", () => {
    expect(hit("open /Users/jsmith/hw/a.py")).toEqual(["jsmith"]);
    expect(hit("C:\\Users\\jsmith\\Documents")).toEqual(["jsmith"]);
    expect(hit("/home/user/x")).toEqual([]);
  });

  it("leaves hashes, UUIDs and plain numbers in code alone", () => {
    const code = "id = '3f2b9c1e-8a7d-4e2f-9b1a-0c3d5e7f9a1b'\nsha = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'\nx = 5405551234";
    expect(findAutoRedactions(code)).toEqual([]);
  });
});

describe("redaction ranges", () => {
  const raw = "my name is Jo Smith and I live at 12 Elm St";

  it("derives displayed text from raw + ranges", () => {
    expect(displayText(raw, [{ id: "a", start: 11, end: 19 }])).toBe(`my name is ${MARKER} and I live at 12 Elm St`);
  });

  it("merges overlapping ranges into one marker", () => {
    const segs = buildSegments(raw, [
      { id: "a", start: 11, end: 15 },
      { id: "b", start: 13, end: 19 },
    ]);
    expect(segs.filter((s) => s.kind === "marker")).toHaveLength(1);
  });

  it("maps a displayed selection after a marker back to raw offsets", () => {
    const ranges = [{ id: "a", start: 11, end: 19 }];
    const disp = displayText(raw, ranges);
    const sel = "12 Elm St";
    const d = disp.indexOf(sel);
    const r = displayToRaw(buildSegments(raw, ranges), d, d + sel.length)!;
    expect(raw.slice(r.start, r.end)).toBe(sel);
  });

  it("widens a selection touching a marker to cover it", () => {
    const ranges = [{ id: "a", start: 11, end: 19 }];
    const disp = displayText(raw, ranges);
    const d = disp.indexOf("ED] and");
    const r = displayToRaw(buildSegments(raw, ranges), d, d + "ED] and".length)!;
    expect(raw.slice(r.start, r.end)).toBe("Jo Smith and");
  });

  it("handles emoji (UTF-16) offsets consistently", () => {
    const s = "hi 😀 secret";
    const d = s.indexOf("secret");
    const r = displayToRaw(buildSegments(s, []), d, d + 6)!;
    expect(s.slice(r.start, r.end)).toBe("secret");
  });
});
