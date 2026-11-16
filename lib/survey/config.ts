// Survey pages are defined in JSON (README 7.1); rendering is generic.
import study from "@/config/study.json";
import demographics from "@/surveys/demographics.json";
import aiLiteracy from "@/surveys/ai_literacy.json";
import tam from "@/surveys/tam.json";
import assignmentContext from "@/surveys/assignment_context.json";
import motivation from "@/surveys/motivation.json";
import ownership from "@/surveys/ownership.json";
import aiHelpfulness from "@/surveys/ai_helpfulness.json";

export type ItemType = "single" | "multi" | "text" | "textarea" | "number" | "date" | "likert7" | "slider" | "instruction";

export interface SurveyItem {
  id: string; // permanent, never reused (README 15.6)
  type: ItemType;
  text: string;
  options?: string[];
  optionsFrom?: "courses";
  /** The option that reveals a free-text box. */
  otherOption?: string;
  /** Options that can't be combined with others in a multi-select. */
  exclusiveOptions?: string[];
  required?: boolean;
  /** Stored raw; reversed in analysis only. */
  reverse?: boolean;
  enabled?: boolean;
  showIf?: { courseType?: "programming" | "writing" };
  min?: number;
  max?: number;
  step?: number;
  anchors?: Record<string, string>;
  draft?: boolean;
  placeholder?: boolean;
  subscale?: string;
}

export interface SurveyPage {
  page_id: string;
  version: string;
  title: string;
  intro?: string;
  vars?: Record<string, string>;
  items: SurveyItem[];
}

export interface Course {
  id: string;
  name: string;
  type: "programming" | "writing";
}

export const STUDY = study as {
  consent: { version: string; title: string; paragraphs: string[]; agreeLabel: string };
  courses: Course[];
  participantPages: string[];
  assignmentPages: string[];
  draftRetentionDays: number;
  templateDefaults: Record<string, string>;
};

const PAGES: Record<string, SurveyPage> = Object.fromEntries(
  ([demographics, aiLiteracy, tam, assignmentContext, motivation, ownership, aiHelpfulness] as SurveyPage[]).map((p) => [p.page_id, p]),
);

export function getPage(pageId: string): SurveyPage | null {
  return PAGES[pageId] ?? null;
}

export function pageScope(pageId: string): "participant" | "submission" | null {
  if (STUDY.participantPages.includes(pageId)) return "participant";
  if (STUDY.assignmentPages.includes(pageId)) return "submission";
  return null;
}

export function courseById(id: string | null | undefined): Course | null {
  return STUDY.courses.find((c) => c.id === id) ?? null;
}

/** Fill {tool}/{task}. Page vars override study defaults. */
export function fillTemplate(text: string, page: SurveyPage): string {
  const vars = { ...STUDY.templateDefaults, ...(page.vars ?? {}) };
  return text.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

export interface Ctx {
  courseType: "programming" | "writing" | null;
}

export function isEnabled(item: SurveyItem): boolean {
  return item.enabled !== false;
}

export function isShown(item: SurveyItem, ctx: Ctx): boolean {
  if (!isEnabled(item)) return false;
  if (item.showIf?.courseType && item.showIf.courseType !== ctx.courseType) return false;
  return true;
}

export function optionsFor(item: SurveyItem): { value: string; label: string }[] {
  if (item.optionsFrom === "courses") return STUDY.courses.map((c) => ({ value: c.id, label: c.name }));
  return (item.options ?? []).map((o) => ({ value: o, label: o }));
}

/** Answer shapes. "Other" text is stored alongside the selection. */
export type Answer =
  | { value: string; other?: string } // single, text, textarea, date
  | { values: string[]; other?: string } // multi
  | { number: number } // number, likert7, slider
  | null;

/** Return an error message, or null if the answer is acceptable. */
export function validate(item: SurveyItem, a: Answer): string | null {
  if (item.type === "instruction") return null;
  const empty =
    a === null ||
    ("value" in a && !a.value.trim()) ||
    ("values" in a && a.values.length === 0) ||
    ("number" in a && !Number.isFinite(a.number));
  if (empty) return item.required ? "Please answer this question." : null;
  if (item.type === "number" && a && "number" in a) {
    if (item.min !== undefined && a.number < item.min) return `Enter at least ${item.min}.`;
    if (item.max !== undefined && a.number > item.max) return `Enter at most ${item.max}.`;
  }
  if (item.type === "date" && a && "value" in a && !/^\d{4}-\d{2}-\d{2}$/.test(a.value)) return "Enter a date.";
  if (item.otherOption && a) {
    const picked = "values" in a ? a.values.includes(item.otherOption) : "value" in a && a.value === item.otherOption;
    const other = "other" in a ? a.other : undefined;
    if (picked && !other?.trim()) return "Please describe.";
  }
  return null;
}
