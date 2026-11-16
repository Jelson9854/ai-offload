import { guardStep } from "@/lib/flow";
import { getConversation, latestJob } from "@/lib/store";
import { captureFailureMessage } from "@/lib/capture-messages";
import { PasteCapture } from "@/components/paste-capture";
import { WaitForCapture } from "./wait";

export const dynamic = "force-dynamic";

/** Shown when capture failed, or the student finished the survey before capture did. */
export default async function FixupPage({ searchParams }: { searchParams: Promise<{ paste?: string }> }) {
  const forcePaste = !!(await searchParams).paste;
  const { submission } = await guardStep("/fixup");
  const job = submission ? latestJob(submission.id) : null;
  const conv = submission ? getConversation(submission.id) : null;
  const pending = !forcePaste && !conv && job && (job.status === "queued" || job.status === "running");

  return (
    <main>
      <h1>{pending ? "Almost there" : "Copy and paste your conversation"}</h1>
      {pending ? (
        <div className="panel">
          <WaitForCapture />
        </div>
      ) : (
        <>
          {job?.status === "failed" && (
            <div className="banner err">
              {captureFailureMessage(job.failureCode)}{" "}
              {job.failureCode === "restricted" && (
                <a href="/submit">Submit a new link</a>
              )}
            </div>
          )}
          <div className="panel">
            <PasteCapture />
          </div>
        </>
      )}
    </main>
  );
}
