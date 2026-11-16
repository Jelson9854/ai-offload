import { fail, json, readJson, withParticipant } from "@/lib/api";
import { getPage, isShown, pageScope, validate, type Answer } from "@/lib/survey/config";
import { courseTypeFor, getActiveSubmission, participantCourse, saveResponses } from "@/lib/store";
import { nextStep } from "@/lib/flow";

type Body = {
  answers: Record<string, Answer>;
  /** true when the student clicks Next: validates, and records unanswered items as skipped. */
  submit?: boolean;
};

export const POST = withParticipant(async (p, req: Request, ctx: { params: Promise<{ pageId: string }> }) => {
  const { pageId } = await ctx.params;
  const page = getPage(pageId);
  const scope = pageScope(pageId);
  if (!page || !scope) return fail("unknown page", 404);
  const body = await readJson<Body>(req);
  if (!body?.answers) return fail("bad request");

  let submissionId = "";
  if (scope === "submission") {
    const sub = getActiveSubmission(p.id);
    if (!sub) return fail("no submission", 409);
    if (sub.status !== "draft") return fail("finalized", 409);
    submissionId = sub.id;
  }

  // Course answer on this very page decides conditional items (demographics).
  const courseAnswer = body.answers["course"];
  const course = courseAnswer && "value" in courseAnswer ? courseAnswer.value : participantCourse(p.id);
  const courseType = courseTypeFor(course);

  const errors: Record<string, string> = {};
  const rows: { itemId: string; value: Answer; status: "answered" | "skipped" | "not_shown" }[] = [];
  for (const item of page.items) {
    if (item.type === "instruction") continue;
    if (!isShown(item, { courseType })) {
      rows.push({ itemId: item.id, value: null, status: "not_shown" });
      continue;
    }
    const a = body.answers[item.id] ?? null;
    const err = validate(item, a);
    const answered = a !== null && validate({ ...item, required: true }, a) === null;
    if (answered) rows.push({ itemId: item.id, value: a, status: "answered" });
    else if (body.submit) {
      if (err) errors[item.id] = err;
      rows.push({ itemId: item.id, value: null, status: "skipped" });
    }
  }
  if (body.submit && Object.keys(errors).length) {
    // Still save what's valid so nothing is lost.
    saveResponses(p.id, submissionId, pageId, rows.filter((r) => r.status === "answered"));
    return json({ errors }, 422);
  }
  saveResponses(p.id, submissionId, pageId, rows);
  return json({ ok: true, next: body.submit ? nextStep(p.id).path : undefined });
});
