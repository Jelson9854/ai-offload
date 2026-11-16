"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Waits for a running capture; gives up into copy-paste (server returns "failed"/"slow" after ~45 s). */
export function WaitForCapture() {
  const router = useRouter();
  const [msg, setMsg] = useState("We're still reading your conversation. This usually takes a few seconds.");
  useEffect(() => {
    let stop = false;
    const poll = async () => {
      const r = await fetch("/api/capture-status", { cache: "no-store" }).catch(() => null);
      const s = r && r.ok ? await r.json() : null;
      if (stop) return;
      if (s?.state === "ready") {
        router.push("/annotate");
        router.refresh();
        return;
      }
      if (s?.state === "failed") {
        if (s.code === "slow") setMsg(s.message);
        else {
          router.refresh();
          return;
        }
      }
      setTimeout(poll, 2000);
    };
    poll();
    return () => {
      stop = true;
    };
  }, [router]);
  return (
    <div>
      <p>{msg}</p>
      <p className="small">
        Don't want to wait? <a href="/fixup?paste=1" onClick={(e) => { e.preventDefault(); router.push("/fixup?paste=1"); }}>Use copy-paste instead</a>.
      </p>
    </div>
  );
}
