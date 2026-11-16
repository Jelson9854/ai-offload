import { guardStep } from "@/lib/flow";
import { getConversation, latestJob } from "@/lib/store";
import { SubmitForm } from "./submit-form";

export const dynamic = "force-dynamic";

export default async function SubmitPage() {
  const { submission } = await guardStep("/submit");
  const conv = submission ? getConversation(submission.id) : null;
  const job = submission ? latestJob(submission.id) : null;
  return (
    <main>
      <h1>Share your AI conversation</h1>
      <p>
        Submit <strong>one</strong> AI conversation you used on this assignment. If you used more than one, choose the one you used most.
      </p>
      {(conv || job) && (
        <div className="banner warn small">
          You already submitted a conversation. Submitting again replaces it, along with any comments and redactions you made on it.
        </div>
      )}
      <SubmitForm />
    </main>
  );
}
