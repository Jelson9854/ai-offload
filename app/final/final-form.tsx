"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";

export function FinalForm() {
  const router = useRouter();
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true); // disabled while in flight; finalize is also idempotent server-side
    setError(null);
    const r = await postJson<{ error?: string }>("/api/finalize", { reviewed });
    if (!r.ok) {
      setBusy(false);
      return setError(r.data?.error ?? "Couldn't submit. Try again.");
    }
    router.push("/done");
    router.refresh();
  }

  return (
    <div>
      <label className="choice">
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
        I have reviewed this conversation and removed anything I do not want to share.
      </label>
      {error && <div className="item-error">{error}</div>}
      <div className="actions">
        <button onClick={submit} disabled={!reviewed || busy}>
          Submit
        </button>
      </div>
    </div>
  );
}
