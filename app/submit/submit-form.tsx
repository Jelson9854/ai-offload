"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson, tzOffsetMinutes } from "@/lib/client";
import { PasteCapture } from "@/components/paste-capture";

export function SubmitForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"link" | "paste">("link");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submitLink(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await postJson<{ next?: string; message?: string; error?: string }>("/api/submit-link", { url, tzOffsetMinutes: tzOffsetMinutes() });
    if (!r.ok) {
      setBusy(false);
      setError(r.data?.message ?? r.data?.error ?? "Something went wrong.");
      // A school Copilot link goes straight to copy-paste (README 4.3).
      if (r.data?.error === "copilot_school") setMode("paste");
      return;
    }
    router.push(r.data!.next!);
    router.refresh();
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 16 }}>
      <div className="panel">
        <div className="actions" style={{ marginTop: 0, marginBottom: 16 }}>
          <button className={mode === "link" ? "" : "secondary"} onClick={() => setMode("link")}>
            I have a share link
          </button>
          <button className={mode === "paste" ? "" : "secondary"} onClick={() => setMode("paste")}>
            My tool doesn't make public links
          </button>
        </div>
        {error && <div className="banner err small">{error}</div>}
        {mode === "link" ? (
          <form onSubmit={submitLink}>
            <label htmlFor="url" className="item-text" style={{ display: "block" }}>
              Share link
            </label>
            <input
              id="url"
              type="url"
              placeholder="https://chatgpt.com/share/…  or  https://claude.ai/share/…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <div className="actions">
              <button type="submit" disabled={busy || !url.trim()}>
                Submit link
              </button>
            </div>
          </form>
        ) : (
          <PasteCapture />
        )}
      </div>

      <div className="panel small">
        <h2 style={{ marginTop: 0 }}>How to get your conversation</h2>
        <ul>
          <li>
            <strong>ChatGPT:</strong> open the chat, click Share, create the link, paste it here.
          </li>
          <li>
            <strong>Claude (personal account):</strong> open the chat, click Share, choose the <strong>public link</strong> option (not
            “share with specific people”), paste the link here.
          </li>
          <li>
            <strong>Claude (school or team account):</strong> public links aren't available. Use copy-paste.
          </li>
          <li>
            <strong>Microsoft Copilot (school account):</strong> share links need a sign-in and won't work. Scroll to the top of the chat,
            select the whole conversation, copy, and paste it into the box.
          </li>
          <li>
            <strong>Gemini and anything else:</strong> use copy-paste.
          </li>
        </ul>
      </div>
    </div>
  );
}
