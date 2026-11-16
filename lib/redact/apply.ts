// Redaction model (README 6, 15.5).
//
// Before finalize, a message's displayed text is DERIVED: raw text + a stored list of
// redaction ranges (in raw-text coordinates). Undo is deleting a list entry, so it
// survives reloads. On finalize the derived text is baked into `messages.text` and
// the raw text and range list are deleted.
//
// Pure functions, no Node imports.

export const MARKER = "[REDACTED]";

export interface RedactionRange {
  id: string;
  start: number;
  end: number;
}

/** A piece of the displayed text: plain raw text, or a marker standing for one or more redactions. */
export type Segment =
  | { kind: "text"; text: string; rawStart: number; rawEnd: number; dispStart: number }
  | { kind: "marker"; ids: string[]; rawStart: number; rawEnd: number; dispStart: number };

/** Build displayed segments. Overlapping or touching ranges merge into one marker. */
export function buildSegments(raw: string, ranges: RedactionRange[]): Segment[] {
  const sorted = [...ranges].filter((r) => r.end > r.start).sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: { start: number; end: number; ids: string[] }[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
      last.ids.push(r.id);
    } else merged.push({ start: r.start, end: r.end, ids: [r.id] });
  }
  const segs: Segment[] = [];
  let pos = 0;
  let disp = 0;
  for (const m of merged) {
    if (m.start > pos) {
      const text = raw.slice(pos, m.start);
      segs.push({ kind: "text", text, rawStart: pos, rawEnd: m.start, dispStart: disp });
      disp += text.length;
    }
    segs.push({ kind: "marker", ids: m.ids, rawStart: m.start, rawEnd: m.end, dispStart: disp });
    disp += MARKER.length;
    pos = m.end;
  }
  if (pos < raw.length) segs.push({ kind: "text", text: raw.slice(pos), rawStart: pos, rawEnd: raw.length, dispStart: disp });
  return segs;
}

export function displayText(raw: string, ranges: RedactionRange[]): string {
  return buildSegments(raw, ranges)
    .map((s) => (s.kind === "text" ? s.text : MARKER))
    .join("");
}

/**
 * Map a selection in DISPLAYED coordinates to a raw-text range. A selection that
 * touches part of a marker is widened to cover that marker's whole raw range.
 * Returns null if the selection is empty or out of bounds.
 */
export function displayToRaw(segs: Segment[], dStart: number, dEnd: number): { start: number; end: number } | null {
  if (dEnd <= dStart) return null;
  const total = segs.length ? segEnd(segs[segs.length - 1]) : 0;
  if (dStart < 0 || dEnd > total) return null;

  const mapPoint = (d: number, side: "start" | "end"): number => {
    for (const s of segs) {
      const sEnd = segEnd(s);
      const inside = side === "start" ? d >= s.dispStart && d < sEnd : d > s.dispStart && d <= sEnd;
      if (!inside) continue;
      if (s.kind === "text") return s.rawStart + (d - s.dispStart);
      return side === "start" ? s.rawStart : s.rawEnd;
    }
    return side === "start" ? 0 : segs.length ? segs[segs.length - 1].rawEnd : 0;
  };
  const start = mapPoint(dStart, "start");
  const end = mapPoint(dEnd, "end");
  return end > start ? { start, end } : null;
}

function segEnd(s: Segment): number {
  return s.dispStart + (s.kind === "text" ? s.text.length : MARKER.length);
}
