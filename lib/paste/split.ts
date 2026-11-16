// Copy-paste fallback (README 4.4, 15.3). Pure functions, shared by client and server.
//
// A Copilot paste marks each assistant turn with the assistant's name on two
// consecutive lines (the second sometimes ending in a colon). Student turns have no
// marker. We detect the doubled-line pattern rather than a fixed name.

export interface Boundary {
  /** Index into `lines` where a message starts. */
  line: number;
  role: "user" | "assistant";
}

export interface SplitResult {
  /** Content lines, with marker line pairs removed. */
  lines: string[];
  /** Message starts, sorted by line. The first always starts at line 0. */
  boundaries: Boundary[];
  /** The detected assistant name, or null when we fell back to manual mode. */
  assistantName: string | null;
  /** Other doubled lines that could be the marker, most frequent first. */
  candidates: { name: string; count: number }[];
  mode: "marker" | "manual";
}

const MAX_MARKER_LEN = 60;

const markerKey = (line: string) => line.replace(/[\s:]+$/, "").trim();

/** All doubled-line candidates and how often each recurs. */
export function findMarkerCandidates(lines: string[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = markerKey(lines[i]);
    if (!a || a.length > MAX_MARKER_LEN) continue;
    if (a !== markerKey(lines[i + 1])) continue;
    if (!/[A-Za-z]/.test(a)) continue; // "}" "}" or "---" "---" are not names
    counts.set(a, (counts.get(a) ?? 0) + 1);
    i++; // don't count a triple as two pairs
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count);
}

/**
 * Split pasted text. `forceName` lets the student answer "Is the assistant called X?"
 * with a different candidate; pass `null` to force manual mode.
 */
export function splitPaste(raw: string, forceName?: string | null): SplitResult {
  const all = raw.replace(/\r\n?/g, "\n").split("\n");
  // Drop leading/trailing blank lines only.
  while (all.length && !all[0].trim()) all.shift();
  while (all.length && !all[all.length - 1].trim()) all.pop();

  const candidates = findMarkerCandidates(all);
  // A marker must recur (README 15.3). With a single turn, fall back to manual.
  const name = forceName === null ? null : forceName ?? (candidates[0] && candidates[0].count >= 2 ? candidates[0].name : null);

  if (!name) {
    return { lines: all, boundaries: all.length ? [{ line: 0, role: "user" }] : [], assistantName: null, candidates, mode: "manual" };
  }

  const lines: string[] = [];
  const boundaries: Boundary[] = [];
  let chunkStart = -1; // index in `lines` where the current assistant chunk begins
  const finishChunk = (chunkEnd: number) => {
    // Pre-select a best guess for where the student's next message starts.
    if (chunkStart < 0 || chunkEnd <= chunkStart) return;
    const guess = guessStudentStart(lines, chunkStart, chunkEnd);
    if (guess !== null) boundaries.push({ line: guess, role: "user" });
  };

  if (all.length && !(markerKey(all[0]) === name && markerKey(all[1] ?? "") === name)) {
    boundaries.push({ line: 0, role: "user" });
  }
  for (let i = 0; i < all.length; i++) {
    if (markerKey(all[i]) === name && i + 1 < all.length && markerKey(all[i + 1]) === name) {
      finishChunk(lines.length);
      chunkStart = lines.length;
      boundaries.push({ line: lines.length, role: "assistant" });
      i++; // skip the second marker line
      continue;
    }
    lines.push(all[i]);
  }
  finishChunk(lines.length);
  return { lines, boundaries: cleanBoundaries(boundaries, lines.length), assistantName: name, candidates, mode: "marker" };
}

/**
 * Best guess: the student's message is the last paragraph of the chunk (after the
 * last blank line), or failing that the last line. Never the chunk's first line.
 * For the final chunk there may be no student message; the student can remove it.
 */
function guessStudentStart(lines: string[], start: number, end: number): number | null {
  if (end - start < 2) return null;
  for (let i = end - 1; i > start + 1; i--) {
    if (!lines[i - 1].trim() && lines[i].trim()) return i;
  }
  return end - 1;
}

/** Sort, drop duplicates and boundaries past the end; the first message always starts at 0. */
export function cleanBoundaries(bs: Boundary[], nLines: number): Boundary[] {
  const byLine = new Map<number, Boundary>();
  for (const b of bs) if (b.line >= 0 && b.line < nLines) byLine.set(b.line, b);
  const out = [...byLine.values()].sort((a, b) => a.line - b.line);
  if (out.length && out[0].line !== 0) out[0] = { ...out[0], line: 0 };
  return out;
}

/** Turn lines + boundaries into messages. Empty messages are dropped. */
export function toMessages(lines: string[], boundaries: Boundary[]): { role: "user" | "assistant"; text: string }[] {
  const bs = cleanBoundaries(boundaries, lines.length);
  const out: { role: "user" | "assistant"; text: string }[] = [];
  bs.forEach((b, i) => {
    const end = i + 1 < bs.length ? bs[i + 1].line : lines.length;
    const text = lines
      .slice(b.line, end)
      .join("\n")
      .replace(/^\n+|\n+$/g, "");
    if (text.trim()) out.push({ role: b.role, text });
  });
  return out;
}
