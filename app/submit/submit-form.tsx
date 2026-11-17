"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson, tzOffsetMinutes } from "@/lib/client";
import { PasteCapture } from "@/components/paste-capture";

type ToolId = "chatgpt" | "claude" | "claude_team" | "copilot_school" | "gemini" | "other";

interface Tool {
  label: string;
  /** "link": we read a share link. "paste": copy-paste only. */
  method: "link" | "paste";
  linkExample?: string;
  steps: React.ReactNode[];
  notes?: React.ReactNode[];
}

// Copy-paste steps shared by every paste tool; tool-specific notes go in `notes`.
const PASTE_STEPS: React.ReactNode[] = [
  "Open the conversation you used for this assignment.",
  <>
    <strong>Scroll to the very top</strong> of the conversation so every message loads. Long chats load older messages only as you scroll
    up.
  </>,
  <>
    Click just before the first word of your first message, then scroll to the bottom and <strong>Shift+click</strong> just after the last
    word of the final reply. This selects the whole conversation without the sidebar or menus. (Ctrl+A / ⌘A also works, but may pick up
    extra page text.)
  </>,
  <>
    Copy with <strong>Ctrl+C</strong> (Windows) or <strong>⌘C</strong> (Mac).
  </>,
  <>
    Click the box above and paste with <strong>Ctrl+V</strong> or <strong>⌘V</strong>. On the next screens you'll check where each of your
    messages starts.
  </>,
];

const TOOLS: Record<ToolId, Tool> = {
  chatgpt: {
    label: "ChatGPT",
    method: "link",
    linkExample: "https://chatgpt.com/share/…",
    steps: [
      <>
        Go to <strong>chatgpt.com</strong> and open the conversation you used for this assignment. Your past chats are listed in the
        sidebar on the left.
      </>,
      <>
        Click <strong>Share</strong> at the top right of the conversation. (On a phone, it's under the <strong>⋯</strong> menu.)
      </>,
      <>
        Click <strong>Create link</strong>. If the chat was shared before, the button may say <strong>Copy link</strong> or{" "}
        <strong>Update link</strong> instead; use that.
      </>,
      <>
        Paste the link into the box above. It should start with <code>https://chatgpt.com/share/</code>.
      </>,
    ],
    notes: [
      "Anyone with the link can see the conversation. After you finish submitting, you can delete the link from ChatGPT's settings (Data controls → Shared links). We keep our own copy.",
    ],
  },
  claude: {
    label: "Claude (personal account)",
    method: "link",
    linkExample: "https://claude.ai/share/…",
    steps: [
      <>
        Go to <strong>claude.ai</strong> and open the conversation you used for this assignment. Past chats are under{" "}
        <strong>Recents</strong> in the sidebar.
      </>,
      <>
        Click <strong>Share</strong> at the top right of the conversation.
      </>,
      <>
        Choose the option that lets <strong>anyone with the link</strong> view the chat (a public link). Don't choose sharing with
        specific people: we can't open those links.
      </>,
      <>
        Click <strong>Copy link</strong> and paste it into the box above. It should start with <code>https://claude.ai/share/</code>.
      </>,
    ],
    notes: [
      "If we tell you the link is restricted, open Share again, switch it to the public option, and submit the new link.",
      "Can't find a public option? Your account may be a school or team account. Choose “Claude (school or team account)” above and use copy-paste.",
    ],
  },
  claude_team: {
    label: "Claude (school or team account)",
    method: "paste",
    steps: PASTE_STEPS,
    notes: ["School and team Claude accounts can't create public links, so copy-paste is the only option."],
  },
  copilot_school: {
    label: "Microsoft Copilot (school account)",
    method: "paste",
    steps: PASTE_STEPS,
    notes: [
      "Copilot share links from school accounts need a Microsoft sign-in, so we can't open them. Please copy-paste instead.",
      "Copilot loads older messages as you scroll up, so check that your first message is on screen before you start selecting.",
    ],
  },
  gemini: {
    label: "Gemini",
    method: "paste",
    steps: PASTE_STEPS,
    notes: ["We can't read Gemini share links yet, so please copy-paste."],
  },
  other: {
    label: "Another AI tool",
    method: "paste",
    steps: PASTE_STEPS,
    notes: ["If your tool has an “Export” or “Copy conversation” option, you can use that and paste the result here."],
  },
};

export function SubmitForm() {
  const router = useRouter();
  const [tool, setTool] = useState<ToolId | "">("");
  const [forcePaste, setForcePaste] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const t = tool ? TOOLS[tool] : null;
  const method = t ? (forcePaste ? "paste" : t.method) : null;

  async function submitLink(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await postJson<{ next?: string; message?: string; error?: string }>("/api/submit-link", { url, tzOffsetMinutes: tzOffsetMinutes() });
    if (!r.ok) {
      setBusy(false);
      // A school Copilot link goes straight to copy-paste (README 4.3).
      if (r.data?.error === "copilot_school") {
        setTool("copilot_school");
        setForcePaste(false);
        setError(null);
        return;
      }
      setError(r.data?.message ?? r.data?.error ?? "Something went wrong.");
      return;
    }
    router.push(r.data!.next!);
    router.refresh();
  }

  return (
    <div className="panel">
      <label htmlFor="tool" className="item-text" style={{ display: "block" }}>
        Which AI tool is the conversation from?
      </label>
      <select
        id="tool"
        value={tool}
        onChange={(e) => {
          setTool(e.target.value as ToolId | "");
          setForcePaste(false);
          setError(null);
        }}
        style={{ maxWidth: 380 }}
      >
        <option value="" disabled>
          Choose a tool…
        </option>
        {(Object.keys(TOOLS) as ToolId[]).map((id) => (
          <option key={id} value={id}>
            {TOOLS[id].label}
          </option>
        ))}
      </select>

      {t && (
        <>
          <div style={{ marginTop: 20 }}>
            {error && <div className="banner err small">{error}</div>}
            {method === "link" ? (
              <form onSubmit={submitLink}>
                <label htmlFor="url" className="item-text" style={{ display: "block" }}>
                  Share link
                </label>
                <input id="url" type="url" placeholder={t.linkExample} value={url} onChange={(e) => setUrl(e.target.value)} />
                <div className="actions">
                  <button type="submit" disabled={busy || !url.trim()}>
                    Submit link
                  </button>
                  <button type="button" className="link small" onClick={() => setForcePaste(true)}>
                    Can't make a link? Copy-paste instead
                  </button>
                </div>
              </form>
            ) : (
              <>
                {/* key resets the paste box when the tool changes */}
                <PasteCapture key={tool} showSteps={false} />
                {forcePaste && (
                  <button type="button" className="link small" style={{ marginTop: 8 }} onClick={() => setForcePaste(false)}>
                    Back to submitting a link
                  </button>
                )}
              </>
            )}
          </div>

          <div className="instructions">
            <h2>How to get your conversation from {t.label}</h2>
            <ol>
              {(method === "link" ? t.steps : PASTE_STEPS).map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
            {method === "link" && t.notes?.map((n, i) => <p key={i} className="muted small">{n}</p>)}
            {method === "paste" && t.method === "paste" && t.notes?.map((n, i) => <p key={i} className="muted small">{n}</p>)}
          </div>
        </>
      )}
    </div>
  );
}
