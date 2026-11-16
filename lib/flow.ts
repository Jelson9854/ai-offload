import "server-only";
import { redirect } from "next/navigation";
import { currentParticipant } from "./session";
import { STUDY } from "./survey/config";
import {
  courseTypeFor,
  getActiveSubmission,
  getConversation,
  hasConsented,
  isPageComplete,
  latestJob,
  participantCourse,
} from "./store";

// Fixed order (README 2):
// Consent -> Demographics -> Submit -> Assignment survey -> (Fix-up) -> Annotate -> Final -> Done

export type Step =
  | { path: "/" }
  | { path: "/consent" }
  | { path: `/survey/${string}` }
  | { path: "/submit" }
  | { path: "/fixup" }
  | { path: "/annotate" }
  | { path: "/final" }
  | { path: "/done" };

export async function requireParticipant() {
  const p = await currentParticipant();
  if (!p) redirect("/");
  return p;
}

/** Where this participant should be right now. */
export function nextStep(participantId: string): Step {
  if (!hasConsented(participantId)) return { path: "/consent" };
  const course = participantCourse(participantId);
  const courseType = courseTypeFor(course);
  for (const pageId of STUDY.participantPages) {
    if (!isPageComplete(participantId, "", pageId, courseType)) return { path: `/survey/${pageId}` };
  }
  const sub = getActiveSubmission(participantId);
  if (!sub) return { path: "/submit" };
  if (sub.status === "finalized") return { path: "/done" };
  const conv = getConversation(sub.id);
  const job = latestJob(sub.id);
  if (!conv && !job) return { path: "/submit" };
  for (const pageId of STUDY.assignmentPages) {
    if (!isPageComplete(participantId, sub.id, pageId, courseType)) return { path: `/survey/${pageId}` };
  }
  // Never reach annotation with an empty conversation (README 2, 15.7).
  if (!conv) return { path: "/fixup" };
  if (!sub.conversationConfirmedAt) return { path: "/annotate" };
  return { path: "/annotate" };
}

/** Redirect if the participant is not allowed on `here` yet. Earlier steps can be revisited. */
export async function guardStep(here: string) {
  const p = await requireParticipant();
  const step = nextStep(p.id);
  const order = ["/consent", "/survey/participant", "/submit", "/survey/assignment", "/fixup", "/annotate", "/final", "/done"];
  const rank = (path: string) => {
    if (path.startsWith("/survey/")) {
      const id = path.slice("/survey/".length);
      return STUDY.participantPages.includes(id) ? 1 : 3;
    }
    return order.indexOf(path);
  };
  const sub = getActiveSubmission(p.id);
  // A finalized submission: everything except Done is closed.
  if (sub?.status === "finalized" && here !== "/done") redirect("/done");
  if (rank(here) > rank(step.path)) {
    // The final page is reachable once annotation is reachable and the conversation is confirmed.
    const finalOk = here === "/final" && step.path === "/annotate" && !!sub?.conversationConfirmedAt;
    if (!finalOk) redirect(step.path);
  }
  return { participant: p, step, submission: sub };
}
