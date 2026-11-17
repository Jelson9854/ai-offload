"use client";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { postJson, tzOffsetMinutes } from "@/lib/client";
import { cleanBoundaries, splitPaste, toMessages, type Boundary } from "@/lib/paste/split";

const MAX_CHARS = 2_000_000;

/**
 * Copy-paste capture with click-to-mark turns (README 4.4).
 * The pasted text is kept in a ref, not a controlled textarea, so a 100k+ character
 * paste doesn't re-render on every change (README 15.3).
 */
export function PasteCapture({ showSteps = true }: { showSteps?: boolean }) {
  const router = useRouter();
  const raw = useRef<string>("");
  const [chars, setChars] = useState(0);
  const [stage, setStage] = useState<"paste" | "name" | "mark" | "confirm">("paste");
  const [name, setName] = useState<string | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [bounds, setBounds] = useState<Boundary[]>([]);
  const [candidates, setCandidates] = useState<{ name: string; count: number }[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function onPaste(e: React.ClipboardEvent) {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    if (text.length > MAX_CHARS) return setError("That paste is too large. Try copying a single conversation.");
    raw.current = text;
    setChars(text.length);
    setError(null);
  }

  const preview = useMemo(() => {
    if (!chars) return null;
    const ls = raw.current.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim());
    return { first: ls.slice(0, 3), last: ls.slice(-3), count: ls.length };
  }, [chars]);

  function analyze(force?: string | null) {
    const r = splitPaste(raw.current, force);
    setLines(r.lines);
    setBounds(r.boundaries);
    setCandidates(r.candidates);
    setName(r.assistantName);
    setSelected(null);
    return r;
  }

  function startAnalysis() {
    const r = analyze();
    setStage(r.candidates.length ? "name" : "mark");
  }

  // ------------------------------------------------------------ marking
  const roleAt = useMemo(() => {
    const out: ("user" | "assistant")[] = [];
    let cur: "user" | "assistant" = "user";
    const byLine = new Map(bounds.map((b) => [b.line, b.role]));
    for (let i = 0; i < lines.length; i++) {
      if (byLine.has(i)) cur = byLine.get(i)!;
      out.push(cur);
    }
    return out;
  }, [lines, bounds]);
  const startAt = useMemo(() => new Map(bounds.map((b) => [b.line, b.role])), [bounds]);

  function setBoundary(line: number, role: "user" | "assistant" | null) {
    setBounds((prev) => {
      const rest = prev.filter((b) => b.line !== line);
      return cleanBoundaries(role ? [...rest, { line, role }] : rest, lines.length);
    });
    setSelected(null);
  }

  const messages = useMemo(() => toMessages(lines, bounds), [lines, bounds]);
  const nUser = messages.filter((m) => m.role === "user").length;

  async function submit() {
    setBusy(true);
    setError(null);
    const r = await postJson<{ next?: string; error?: string }>("/api/paste", { messages, tzOffsetMinutes: tzOffsetMinutes() });
    if (!r.ok) {
      setBusy(false);
      return setError(r.data?.error ?? "Couldn't save. Try again.");
    }
    router.push(r.data!.next!);
    router.refresh();
  }

  // ------------------------------------------------------------ render
  if (stage === "paste") {
    return (
      <div>
        {showSteps && (
          <ol>
            <li>Open the conversation and scroll to the very top so all messages load.</li>
            <li>Select the whole conversation and copy it.</li>
            <li>Click the box below and paste (Ctrl+V or ⌘V).</li>
          </ol>
        )}
        {!showSteps && (
          <label className="item-text" style={{ display: "block" }}>
            Paste your conversation
          </label>
        )}
        <textarea
          aria-label="Paste your conversation here"
          placeholder="Paste your conversation here"
          onPaste={onPaste}
          value=""
          onChange={() => {}}
          style={{ minHeight: 120 }}
        />
        {error && <div className="item-error">{error}</div>}
        {preview && (
          <div className="banner info small" style={{ marginTop: 12 }}>
            <div>
              <strong>{chars.toLocaleString()} characters pasted</strong> ({preview.count} non-empty lines). Check this is the right
              conversation:
            </div>
            <div className="transcript" style={{ marginTop: 6 }}>
              {preview.first.join("\n")}
              {"\n…\n"}
              {preview.last.join("\n")}
            </div>
          </div>
        )}
        <div className="actions">
          <button disabled={!chars} onClick={startAnalysis}>
            Continue
          </button>
        </div>
      </div>
    );
  }

  if (stage === "name") {
    return (
      <div>
        <p className="item-text">Is the assistant called “{candidates[0].name}”?</p>
        <p className="muted small">We use the assistant's name, which appears above each of its replies, to split the conversation.</p>
        <div>
          {candidates.slice(0, 5).map((c) => (
            <label className="choice" key={c.name}>
              <input type="radio" name="asst" checked={name === c.name} onChange={() => analyze(c.name)} />
              {c.name} <span className="muted small">(appears {c.count}×)</span>
            </label>
          ))}
          <label className="choice">
            <input type="radio" name="asst" checked={name === null} onChange={() => analyze(null)} />
            None of these. I'll mark the messages myself.
          </label>
        </div>
        <div className="actions">
          <button className="secondary" onClick={() => setStage("paste")}>
            Back
          </button>
          <button onClick={() => setStage("mark")}>Continue</button>
        </div>
      </div>
    );
  }

  if (stage === "mark") {
    return (
      <div>
        <div className="banner info small">
          {name ? (
            <>
              We split the conversation at each reply from <strong>{name}</strong>. Your messages are shaded blue. For each reply, check
              where <strong>your next message starts</strong>. If it's wrong, click the first line of your message and choose “My message
              starts here.”
            </>
          ) : (
            <>
              Click the first line of each message and choose whose message it is. Everything until the next marked line belongs to that
              message.
            </>
          )}{" "}
          You can also remove a break to merge two messages, or flip who sent a message.
        </div>
        <div className="lines">
          {lines.map((l, i) => {
            const start = startAt.get(i);
            const role = roleAt[i];
            return (
              <div key={i}>
                <div
                  className={`line ${start ? `start-${start}` : ""} ${role === "user" ? "in-user" : ""}`}
                  onClick={() => setSelected(selected === i ? null : i)}
                >
                  <div className="gutter">
                    {start && <span className={`role-pill ${start}`}>{start === "user" ? "You" : "AI"}</span>}
                  </div>
                  <div className="content">{l || " "}</div>
                </div>
                {selected === i && (
                  <div className="actions small" style={{ margin: 0, padding: "6px 8px", background: "var(--hover-soft)", gap: 8 }}>
                    {start !== "user" && (
                      <button className="secondary" onClick={() => setBoundary(i, "user")}>
                        My message starts here
                      </button>
                    )}
                    {start !== "assistant" && (
                      <button className="secondary" onClick={() => setBoundary(i, "assistant")}>
                        AI message starts here
                      </button>
                    )}
                    {start && i > 0 && (
                      <button className="secondary" onClick={() => setBoundary(i, null)}>
                        Remove break (merge with message above)
                      </button>
                    )}
                    <button className="link" onClick={() => setSelected(null)}>
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="actions">
          <button className="secondary" onClick={() => setStage(candidates.length ? "name" : "paste")}>
            Back
          </button>
          <button onClick={() => setStage("confirm")} disabled={messages.length === 0}>
            Continue
          </button>
          <span className="muted small">
            {messages.length} messages ({nUser} yours)
          </span>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="item-text">
        We found {messages.length} messages: {nUser} from you and {messages.length - nUser} from the AI. Does this match your
        conversation?
      </p>
      <ol className="small">
        {messages.map((m, i) => (
          <li key={i}>
            <strong>{m.role === "user" ? "You" : "AI"}:</strong>{" "}
            <span className="muted">{m.text.split("\n")[0].slice(0, 100)}</span>
          </li>
        ))}
      </ol>
      {error && <div className="item-error">{error}</div>}
      <div className="actions">
        <button className="secondary" onClick={() => setStage("mark")}>
          No, fix it
        </button>
        <button onClick={submit} disabled={busy}>
          Yes, this matches
        </button>
      </div>
    </div>
  );
}
