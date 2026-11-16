import { notFound } from "next/navigation";
import { guardStep } from "@/lib/flow";
import { STUDY, fillTemplate, getPage, isShown, optionsFor, pageScope } from "@/lib/survey/config";
import { courseTypeFor, getActiveSubmission, getResponses, participantCourse } from "@/lib/store";
import { SurveyForm, type ClientItem } from "./survey-form";
import { CaptureBanner } from "@/components/capture-banner";

export const dynamic = "force-dynamic";

export default async function SurveyPage({ params }: { params: Promise<{ pageId: string }> }) {
  const { pageId } = await params;
  const page = getPage(pageId);
  const scope = pageScope(pageId);
  if (!page || !scope) notFound();
  const { participant } = await guardStep(`/survey/${pageId}`);

  const sub = scope === "submission" ? getActiveSubmission(participant.id) : null;
  const submissionId = sub?.id ?? "";
  const courseType = courseTypeFor(participantCourse(participant.id));
  const saved = getResponses(participant.id, submissionId, pageId);

  const items: ClientItem[] = page.items
    .filter((i) => i.enabled !== false)
    .map((i) => ({
      id: i.id,
      type: i.type,
      text: fillTemplate(i.text, page),
      options: optionsFor(i),
      otherOption: i.otherOption,
      exclusiveOptions: i.exclusiveOptions,
      required: !!i.required,
      min: i.min,
      max: i.max,
      step: i.step,
      anchors: i.anchors,
      draft: !!i.draft,
      placeholder: !!i.placeholder,
      showIf: i.showIf,
      initiallyShown: isShown(i, { courseType }),
    }));

  const initial = Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, v.value]));
  const sequence = scope === "participant" ? STUDY.participantPages : STUDY.assignmentPages;
  const idx = sequence.indexOf(pageId);
  const back = idx > 0 ? `/survey/${sequence[idx - 1]}` : scope === "submission" ? "/submit" : null;
  const courseTypes = Object.fromEntries(STUDY.courses.map((c) => [c.id, c.type]));

  return (
    <main>
      {scope === "submission" && <CaptureBanner />}
      <p className="muted small">
        {scope === "participant" ? "About you" : "About this assignment"} · page {idx + 1} of {sequence.length}
      </p>
      <h1>{fillTemplate(page.title, page)}</h1>
      {page.intro && <p className="muted">{fillTemplate(page.intro, page)}</p>}
      <div className="panel">
        <SurveyForm pageId={pageId} items={items} initial={initial} backHref={back} courseType={courseType} courseTypes={courseTypes} />
      </div>
    </main>
  );
}
