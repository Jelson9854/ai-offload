"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";

type Segment = { kind: "text"; text: string } | { kind: "marker"; ids: string[] };

interface Msg {
  id: string;
  index: number;
  role: "user" | "assistant";
  text: string;
  segments: Segment[];
  placeholders: string[];
}

const MARKER = "[REDACTED]";
const PLACEHOLDER_RE = /(\[(?:Image|File|Tool(?::[^\]\n]{0,60})?)\])/g;
const COLLAPSE_LINES = 12;

// Sequence numbers increase across reloads, so the server can drop out-of-order saves (README 15.4).
let seqCounter = 0;
const nextSeq = () => Date.now() * 1000 + (seqCounter++ % 1000);

export function Annotator(props: {
  messages: Msg[];
  annotations: Record<string, { text: string; seq: number }>;
  confirmed: boolean;
  captureMethod: string;
}) {
  const router = useRouter();
  const [confirmed, setConfirmed] = useState(props.confirmed);
  const [messages, setMessages] = useState(props.messages);
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(props.annotations).map(([k, v]) => [k, v.text])),
  );
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Object.entries(props.annotations).filter(([, v]) => v.text).map(([k]) => [k, true])),
  );
  const [showInstructions, setShowInstructions] = useState(true);
  const [selection, setSelection] = useState<{ messageId: string; start: number; end: number; text: string } | null>(null);
  const [selHint, setSelHint] = useState<string | null>(null);
  const [nudge, setNudge] = useState<Msg[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userMsgs = messages.filter((m) => m.role === "user");
  const commented = userMsgs.filter((m) => notes[m.id]?.trim()).length;

  // ---------------------------------------------------------------- autosave
  const pending = useRef(new Map<string, { text: string; seq: number }>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [saveState, setSaveState] = useState<Record<string, "saving" | "saved" | "error">>({});

  const save = useCallback(async (key: string) => {
    const p = pending.current.get(key);
    if (!p) return;
    pending.current.delete(key);
    setSaveState((s) => ({ ...s, [key]: "saving" }));
    const r = await postJson("/api/annotation", { messageId: key || null, text: p.text, seq: p.seq });
    setSaveState((s) => ({ ...s, [key]: r.ok ? "saved" : "error" }));
    if (r.status === 409) setError("This submission is already finalized.");
  }, []);

  function edit(key: string, text: string) {
    setNotes((n) => ({ ...n, [key]: text }));
    pending.current.set(key, { text, seq: nextSeq() });
    const t = timers.current.get(key);
    if (t) clearTimeout(t);
    timers.current.set(key, setTimeout(() => save(key), 700));
  }

  function flushOne(key: string) {
    const t = timers.current.get(key);
    if (t) clearTimeout(t);
    save(key);
  }

  // Last-chance flush when the tab is hidden or closed (README 15.4).
  useEffect(() => {
    const flushAll = () => {
      for (const [key, p] of pending.current) {
        navigator.sendBeacon("/api/annotation", new Blob([JSON.stringify({ messageId: key || null, text: p.text, seq: p.seq })], { type: "application/json" }));
      }
      pending.current.clear();
    };
    const onVis = () => document.visibilityState === "hidden" && flushAll();
    window.addEventListener("pagehide", flushAll);
    document.addEventListener("visibilitychange", onVis);
    // Reload status on focus so a finalized submission can't be edited from a cached page.
    const onFocus = () => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("pagehide", flushAll);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
  }, [router]);

  // ---------------------------------------------------------------- selection -> redact
  useEffect(() => {
    const onSel = () => {
      const sel = document.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelection(null);
        setSelHint(null);
        return;
      }
      const range = sel.getRangeAt(0);
      const startC = containerOf(range.startContainer);
      const endC = containerOf(range.endContainer);
      if (!startC && !endC) {
        setSelection(null);
        return;
      }
      // Both ends must be inside the same message (README 15.5).
      if (!startC || startC !== endC) {
        setSelection(null);
        setSelHint("Select text within a single message to redact it.");
        return;
      }
      const pre = document.createRange();
      pre.selectNodeContents(startC);
      pre.setEnd(range.startContainer, range.startOffset);
      const start = pre.toString().length;
      const text = range.toString();
      setSelHint(null);
      setSelection({ messageId: startC.dataset.msgId!, start, end: start + text.length, text });
    };
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, []);

  async function redact() {
    if (!selection) return;
    setError(null);
    const r = await postJson<{ messageId: string; text: string; segments: Segment[]; error?: string }>("/api/redact", selection);
    if (!r.ok) {
      setError(r.data?.error === "selection_mismatch" ? "That selection didn't match. Expand the message fully and try again." : "Couldn't redact. Try again.");
      return;
    }
    updateMessage(r.data!);
    document.getSelection()?.removeAllRanges();
    setSelection(null);
  }

  async function undo(messageId: string, ids: string[]) {
    if (!confirm("Undo this redaction? The original text will be shown again.")) return;
    const r = await postJson<{ messageId: string; text: string; segments: Segment[] }>("/api/redact", { messageId, ids }, "DELETE");
    if (r.ok) updateMessage(r.data!);
  }

  function updateMessage(d: { messageId: string; text: string; segments: Segment[] }) {
    setMessages((ms) => ms.map((m) => (m.id === d.messageId ? { ...m, text: d.text, segments: d.segments } : m)));
  }

  // ---------------------------------------------------------------- confirm & continue
  async function confirmConversation() {
    const r = await postJson("/api/confirm", {});
    if (r.ok) setConfirmed(true);
    else setError("Couldn't save. Try again.");
  }

  function goFinal(force = false) {
    for (const key of [...pending.current.keys()]) flushOne(key);
    const missing = userMsgs.filter((m) => !notes[m.id]?.trim());
    if (missing.length && !force) {
      setNudge(missing);
      return;
    }
    router.push("/final");
  }

  // ---------------------------------------------------------------- render
  if (!confirmed) {
    return (
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <h1>Is this your conversation?</h1>
        <div className="panel">
          <p>
            We found <strong>{messages.length} messages</strong>: {userMsgs.length} from you and {messages.length - userMsgs.length} from
            the AI. Check the first few below.
          </p>
          <div className="transcript small" style={{ maxHeight: 300, overflow: "auto", border: "1px solid var(--line)", padding: 10, borderRadius: 6 }}>
            {messages.slice(0, 6).map((m) => (
              <div key={m.id} style={{ marginBottom: 10 }}>
                <strong>{m.role === "user" ? "You" : "AI"}:</strong> {m.text.slice(0, 280)}
                {m.text.length > 280 ? "…" : ""}
              </div>
            ))}
          </div>
          {error && <div className="item-error">{error}</div>}
          <div className="actions">
            <button onClick={confirmConversation}>Yes, this is my conversation</button>
            <a className="btn secondary" href="/submit">
              No, submit a different one
            </a>
            {props.captureMethod === "paste" && (
              <a className="btn secondary" href="/fixup?paste=1">
                Fix the message splits
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1>Comment on your conversation</h1>
      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong>Instructions</strong>
          <button className="link small" onClick={() => setShowInstructions((v) => !v)}>
            {showInstructions ? "Hide" : "Show"}
          </button>
        </div>
        {showInstructions && (
          <div style={{ marginTop: 8 }}>
            <p>Below is the conversation you submitted. Click any of your messages to add a comment.</p>
            <p>
              For each message you sent, tell us in your own words: What were you trying to do? Why did you ask it this way? What was going
              on in your work at that moment? What did you do with the answer?
            </p>
            <p>There are no right answers. We are interested in your thinking, not in judging how you used AI.</p>
            <p style={{ marginBottom: 0 }}>
              If anything in the conversation is private, select the text and click <strong>Redact</strong> to remove it permanently.
            </p>
          </div>
        )}
      </div>

      <div className="panel">
        <label className="item-text" htmlFor="conv-level" style={{ display: "block" }}>
          Where were you in the assignment when you opened this chat?
        </label>
        <textarea id="conv-level" value={notes[""] ?? ""} onChange={(e) => edit("", e.target.value)} onBlur={() => flushOne("")} />
        <SaveNote state={saveState[""]} />
      </div>

      <div className="sticky-tools">
        <span>
          You have commented on <strong>{commented}</strong> of <strong>{userMsgs.length}</strong> of your messages.
        </span>
        <span style={{ flex: 1 }} />
        <span className="muted small">{selHint ?? (selection ? `"${truncate(selection.text, 40)}" selected` : "Select text to redact it")}</span>
        <button onClick={redact} disabled={!selection} title="Remove the selected text permanently">
          Redact
        </button>
      </div>
      {error && <div className="banner err small">{error}</div>}

      <div className="anno-grid">
        {messages.map((m) => (
          <Row
            key={m.id}
            m={m}
            note={notes[m.id] ?? ""}
            open={!!open[m.id]}
            onOpen={() => setOpen((o) => ({ ...o, [m.id]: true }))}
            onEdit={(t) => edit(m.id, t)}
            onBlur={() => flushOne(m.id)}
            saveState={saveState[m.id]}
            onUndo={(ids) => undo(m.id, ids)}
          />
        ))}
      </div>

      {nudge && (
        <div className="banner warn" style={{ marginTop: 20 }}>
          <p>
            You haven't commented on {nudge.length} of your messages yet. Comments help us most when they cover every message you sent:
          </p>
          <ul className="small">
            {nudge.map((m) => (
              <li key={m.id}>
                <a href={`#msg-${m.id}`} onClick={() => setOpen((o) => ({ ...o, [m.id]: true }))}>
                  “{truncate(m.text.split("\n")[0], 70)}”
                </a>
              </li>
            ))}
          </ul>
          <div className="actions">
            <button className="secondary" onClick={() => setNudge(null)}>
              Keep commenting
            </button>
            <button onClick={() => goFinal(true)}>Continue anyway</button>
          </div>
        </div>
      )}
      <div className="actions" style={{ marginTop: 28 }}>
        <button onClick={() => goFinal(false)}>Continue to review and submit</button>
      </div>
    </div>
  );
}

function Row(props: {
  m: Msg;
  note: string;
  open: boolean;
  onOpen: () => void;
  onEdit: (t: string) => void;
  onBlur: () => void;
  saveState?: "saving" | "saved" | "error";
  onUndo: (ids: string[]) => void;
}) {
  const { m } = props;
  const lineCount = useMemo(() => m.text.split("\n").length, [m.text]);
  const long = m.role === "assistant" && lineCount > COLLAPSE_LINES + 3;
  const [expanded, setExpanded] = useState(!long);
  const segs = expanded ? m.segments : truncateSegments(m.segments, COLLAPSE_LINES);
  const isUser = m.role === "user";

  return (
    <>
      <div className={`msg ${m.role}`} id={`msg-${m.id}`}>
        <div className="msg-head">
          <span>{isUser ? "You" : "AI"}</span>
          <span>#{m.index + 1}</span>
        </div>
        {/* One text container per message; selection offsets are computed against its text. */}
        <div className="transcript" data-msg-text="" data-msg-id={m.id} onClick={() => isUser && !window.getSelection()?.toString() && props.onOpen()}>
          {segs.map((s, i) =>
            s.kind === "marker" ? (
              <span key={i} className="ph redacted" title="Redacted. Click to undo." onClick={(e) => { e.stopPropagation(); props.onUndo(s.ids); }}>
                {MARKER}
              </span>
            ) : (
              <TextWithPlaceholders key={i} text={s.text} />
            ),
          )}
        </div>
        {long && (
          <button className="link small" style={{ marginTop: 6 }} onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Show less" : `Show more (${lineCount} lines)`}
          </button>
        )}
      </div>
      <div className="comment">
        {props.open || props.note ? (
          <>
            <textarea
              autoFocus={props.open && !props.note}
              placeholder={isUser ? "What were you trying to do? Why did you ask it this way? What did you do with the answer?" : "Comment on this reply (optional)"}
              value={props.note}
              onChange={(e) => props.onEdit(e.target.value)}
              onBlur={props.onBlur}
            />
            <SaveNote state={props.saveState} />
          </>
        ) : (
          <button className={`add-comment ${isUser ? "" : "assistant secondary"}`} onClick={props.onOpen}>
            {isUser ? "+ Add your comment" : "+ Comment (optional)"}
          </button>
        )}
      </div>
    </>
  );
}

/** Placeholders shown as-is but visually muted. Rendered as text nodes only, never HTML (README 15.2). */
function TextWithPlaceholders({ text }: { text: string }) {
  const parts = text.split(PLACEHOLDER_RE);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className="ph">
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

// Always takes up its line, so a blur-triggered save never shifts the layout under the
// pointer between mousedown and mouseup (which swallowed clicks).
function SaveNote({ state }: { state?: "saving" | "saved" | "error" }) {
  return (
    <div className="saved" aria-live="polite">
      {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : state === "error" ? "Couldn't save. Check your connection." : " "}
    </div>
  );
}

/** Keep a prefix of the segments covering the first n lines, so collapsed text is a prefix of the full text. */
function truncateSegments(segs: Segment[], n: number): Segment[] {
  const out: Segment[] = [];
  let lines = 0;
  for (const s of segs) {
    if (s.kind === "marker") {
      out.push(s);
      continue;
    }
    const parts = s.text.split("\n");
    if (lines + parts.length - 1 < n) {
      out.push(s);
      lines += parts.length - 1;
      continue;
    }
    out.push({ kind: "text", text: parts.slice(0, n - lines).join("\n") + " …" });
    break;
  }
  return out;
}

function containerOf(node: Node): HTMLElement | null {
  const el = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement;
  return (el?.closest("[data-msg-text]") as HTMLElement) ?? null;
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + "…" : s;
}
