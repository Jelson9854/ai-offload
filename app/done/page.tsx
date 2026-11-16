import { redirect } from "next/navigation";
import { guardStep } from "@/lib/flow";
import { getConversation } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function DonePage() {
  const { submission } = await guardStep("/done");
  if (!submission || submission.status !== "finalized") redirect("/annotate");
  const conv = getConversation(submission.id);
  return (
    <main>
      <h1>Thank you!</h1>
      <div className="panel">
        <p>Your submission is complete. Your completion code is:</p>
        <p style={{ fontSize: "1.8rem", fontFamily: "var(--mono)", letterSpacing: 2 }}>{submission.completionCode}</p>
        <p>Give this code to the research team.</p>
        {conv?.captureMethod === "headless" && (
          <div className="banner info small">
            We've saved a copy of your conversation, so you can now delete the share link you created if you'd like. It still points to the
            original, unredacted chat.
          </div>
        )}
      </div>
    </main>
  );
}
