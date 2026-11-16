import { redirect } from "next/navigation";
import { guardStep } from "@/lib/flow";
import { getAnnotations, getConversation, getMessages, getRedactions } from "@/lib/store";
import { FinalForm } from "./final-form";

export const dynamic = "force-dynamic";

export default async function FinalPage() {
  const { submission } = await guardStep("/final");
  const conv = submission ? getConversation(submission.id) : null;
  if (!submission || !conv || !submission.conversationConfirmedAt) redirect("/annotate");
  const msgs = getMessages(conv.id);
  const nUser = msgs.filter((m) => m.role === "user").length;
  const anns = getAnnotations(conv.id).filter((a) => a.text.trim());
  const reds = getRedactions(conv.id);
  return (
    <main>
      <h1>Review and submit</h1>
      <div className="panel">
        <ul>
          <li>
            {msgs.length} messages ({nUser} from you)
          </li>
          <li>{anns.filter((a) => a.messageId).length} message comments, {anns.some((a) => !a.messageId) ? "plus" : "no"} answer about where you were in the assignment</li>
          <li>
            {reds.filter((r) => r.source === "manual").length} redactions by you, {reds.filter((r) => r.source === "auto").length} made
            automatically (things like emails and keys)
          </li>
        </ul>
        <p>
          After you submit, the original text of anything redacted is deleted for good and you can't make more changes.{" "}
          <a href="/annotate">Go back to the conversation</a> if you want to check it again.
        </p>
        <FinalForm />
      </div>
    </main>
  );
}
