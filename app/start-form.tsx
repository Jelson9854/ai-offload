"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";

export function StartForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await postJson<{ next?: string; error?: string }>("/api/session", { code });
    setBusy(false);
    if (!r.ok) return setError(r.data?.error ?? "Something went wrong.");
    router.push(r.data!.next!);
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="code" className="item-text" style={{ display: "block" }}>
        Participant code
      </label>
      <input
        id="code"
        type="text"
        autoComplete="off"
        spellCheck={false}
        placeholder="XXXX-XXXX-XXXX-XXXX"
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      {error && <div className="item-error">{error}</div>}
      <div className="actions">
        <button type="submit" disabled={busy || !code.trim()}>
          Continue
        </button>
      </div>
    </form>
  );
}
