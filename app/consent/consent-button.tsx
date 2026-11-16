"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";

export function ConsentButton({ label }: { label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <div className="actions">
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const r = await postJson<{ next: string }>("/api/consent", {});
          if (r.ok) router.push(r.data!.next);
          else setBusy(false);
        }}
      >
        {label}
      </button>
    </div>
  );
}
