import { guardStep } from "@/lib/flow";
import { STUDY } from "@/lib/survey/config";
import { ConsentButton } from "./consent-button";

export const dynamic = "force-dynamic";

export default async function ConsentPage() {
  await guardStep("/consent");
  const c = STUDY.consent;
  return (
    <main>
      <h1>{c.title}</h1>
      <div className="panel">
        {c.paragraphs.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        <p className="muted small">Consent version: {c.version}</p>
        <ConsentButton label={c.agreeLabel} />
      </div>
    </main>
  );
}
