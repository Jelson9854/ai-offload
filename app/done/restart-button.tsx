"use client";
import { useState } from "react";

export function RestartButton() {
  const [busy, setBusy] = useState(false);

  async function restart() {
    setBusy(true);
    await fetch("/api/session", { method: "DELETE" }).catch(() => {});
    // Full navigation so the landing page re-renders without the cleared session cookie.
    window.location.href = "/";
  }

  return (
    <div className="actions">
      <button type="button" onClick={restart} disabled={busy}>
        Start over
      </button>
    </div>
  );
}
