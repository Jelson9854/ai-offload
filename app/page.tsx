import { redirect } from "next/navigation";
import { currentParticipant } from "@/lib/session";
import { nextStep } from "@/lib/flow";
import { StartForm } from "./start-form";

export const dynamic = "force-dynamic";

export default async function StartPage() {
  const p = await currentParticipant();
  if (p) redirect(nextStep(p.id).path);
  return (
    <main>
      <h1>Welcome</h1>
      <p>
        This study looks at how students use AI on homework. Enter the participant code the research team gave you. If you started
        before, the same code picks up where you left off.
      </p>
      <div className="panel">
        <StartForm />
      </div>
    </main>
  );
}
