import { redirect } from "next/navigation";
import { guardStep } from "@/lib/flow";
import { conversationView, getAnnotations, getConversation } from "@/lib/store";
import { Annotator } from "./annotator";

export const dynamic = "force-dynamic";

export default async function AnnotatePage() {
  const { submission } = await guardStep("/annotate");
  // Server-side check: never show annotation without a conversation (README 15.7).
  const conv = submission ? getConversation(submission.id) : null;
  if (!submission || !conv) redirect("/fixup");

  const messages = conversationView(conv.id);
  const anns = getAnnotations(conv.id);
  const annotations = Object.fromEntries(anns.map((a) => [a.messageId, { text: a.text, seq: a.seq }]));

  return (
    <main className="wide">
      <Annotator
        messages={messages}
        annotations={annotations}
        confirmed={!!submission.conversationConfirmedAt}
        captureMethod={conv.captureMethod}
      />
    </main>
  );
}
