"use client";
import { useEffect, useState } from "react";

type Status =
  | { state: "none" | "queued" | "running" }
  | { state: "ready"; messageCount?: number; method?: string }
  | { state: "failed"; code: string; message: string };

/**
 * Shows the capture job state while the student answers the survey, and fails fast
 * with a banner linking to the paste fallback (README 2).
 */
export function CaptureBanner() {
  const [s, setS] = useState<Status | null>(null);

  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await fetch("/api/capture-status", { cache: "no-store" });
        if (r.ok) {
          const data = (await r.json()) as Status;
          if (!stop) setS(data);
          if (data.state === "ready" || data.state === "none" || (data.state === "failed" && data.code !== "slow")) return;
        }
      } catch {
        /* keep polling */
      }
      if (!stop) t = setTimeout(poll, 2000);
    };
    poll();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, []);

  if (!s || s.state === "none") return null;
  if (s.state === "queued" || s.state === "running") {
    return <div className="banner info small">Reading your conversation in the background. Keep going with the questions.</div>;
  }
  if (s.state === "ready") {
    return (
      <div className="banner ok small">
        Conversation received{s.messageCount ? ` (${s.messageCount} messages)` : ""}.
      </div>
    );
  }
  if (s.state !== "failed") return null;
  return (
    <div className="banner err">
      <strong>We couldn't read your link.</strong> {s.message}{" "}
      {s.code === "restricted" ? <a href="/submit">Submit a new link</a> : <a href="/fixup">Use copy-paste</a>}
      {s.code === "restricted" && (
        <>
          {" "}
          or <a href="/fixup">use copy-paste</a>
        </>
      )}
      .
    </div>
  );
}
