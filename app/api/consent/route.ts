import { json, withParticipant } from "@/lib/api";
import { recordConsent } from "@/lib/store";
import { nextStep } from "@/lib/flow";

export const POST = withParticipant(async (p) => {
  recordConsent(p.id);
  return json({ next: nextStep(p.id).path });
});
