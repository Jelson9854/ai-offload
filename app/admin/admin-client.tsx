"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";

export function AdminLogin() {
  const router = useRouter();
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await postJson("/api/admin/login", { secret });
        if (r.ok) router.refresh();
        else setError("Wrong secret.");
      }}
    >
      <label className="item-text" htmlFor="secret" style={{ display: "block" }}>
        Admin secret
      </label>
      <input id="secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} />
      {error && <div className="item-error">{error}</div>}
      <div className="actions">
        <button type="submit">Sign in</button>
      </div>
    </form>
  );
}

export function CodeGenerator() {
  const router = useRouter();
  const [count, setCount] = useState(5);
  const [codes, setCodes] = useState<string[]>([]);
  return (
    <div>
      <div className="actions" style={{ marginTop: 0 }}>
        <input type="number" min={1} max={200} value={count} onChange={(e) => setCount(Number(e.target.value))} style={{ width: 90 }} />
        <button
          onClick={async () => {
            const r = await postJson<{ codes: string[] }>("/api/admin/codes", { count });
            if (r.ok) {
              setCodes(r.data!.codes);
              router.refresh();
            }
          }}
        >
          Generate codes
        </button>
      </div>
      {codes.length > 0 && (
        <textarea readOnly value={codes.join("\n")} style={{ marginTop: 12, fontFamily: "var(--mono)" }} rows={Math.min(codes.length, 10)} />
      )}
    </div>
  );
}
