"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";
import type { Answer, ItemType } from "@/lib/survey/config";

export interface ClientItem {
  id: string;
  type: ItemType;
  text: string;
  options: { value: string; label: string }[];
  otherOption?: string;
  exclusiveOptions?: string[];
  required: boolean;
  min?: number;
  max?: number;
  step?: number;
  anchors?: Record<string, string>;
  draft: boolean;
  placeholder: boolean;
  showIf?: { courseType?: string };
  initiallyShown: boolean;
}

type Answers = Record<string, Answer>;

const LIKERT_ANCHORS = { "1": "Strongly disagree", "7": "Strongly agree" };

export function SurveyForm(props: {
  pageId: string;
  items: ClientItem[];
  initial: Answers;
  backHref: string | null;
  courseType: string | null;
  courseTypes: Record<string, string>;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>(props.initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(answers);
  latest.current = answers;

  // The course chosen on this page (demographics) controls conditional items.
  const courseAnswer = answers["course"];
  const courseType = courseAnswer && "value" in courseAnswer ? props.courseTypes[courseAnswer.value] ?? null : props.courseType;
  const shown = (i: ClientItem) => !i.showIf?.courseType || i.showIf.courseType === courseType;

  // Autosave per page on a debounce (README 2).
  async function autosave() {
    if (!dirty.current) return;
    dirty.current = false;
    setSaveState("saving");
    const r = await postJson(`/api/survey/${props.pageId}`, { answers: latest.current });
    setSaveState(r.ok ? "saved" : "error");
  }
  useEffect(() => {
    const flush = () => {
      if (!dirty.current) return;
      navigator.sendBeacon?.(`/api/survey/${props.pageId}`, new Blob([JSON.stringify({ answers: latest.current })], { type: "application/json" }));
      dirty.current = false;
    };
    const onVis = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [props.pageId]);

  function set(id: string, a: Answer) {
    setAnswers((prev) => ({ ...prev, [id]: a }));
    setErrors((prev) => {
      const { [id]: _, ...rest } = prev;
      return rest;
    });
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(autosave, 800);
  }

  async function next() {
    if (timer.current) clearTimeout(timer.current);
    dirty.current = false;
    setBusy(true);
    const r = await postJson<{ errors?: Record<string, string>; next?: string }>(`/api/survey/${props.pageId}`, {
      answers,
      submit: true,
    });
    if (r.status === 422 && r.data?.errors) {
      setErrors(r.data.errors);
      setBusy(false);
      const first = Object.keys(r.data.errors)[0];
      document.getElementById(`item-${first}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!r.ok) {
      setBusy(false);
      setSaveState("error");
      return;
    }
    router.push(r.data!.next!);
    router.refresh();
  }

  return (
    <div>
      {props.items.filter(shown).map((item) => (
        <div className="item" key={item.id} id={`item-${item.id}`}>
          {item.type !== "instruction" && (
            <div className="item-text">
              {item.text}
              {item.required ? "" : <span className="muted small"> (optional)</span>}
              {item.draft && <span className="tag">draft wording</span>}
              {item.placeholder && <span className="tag">placeholder</span>}
            </div>
          )}
          <ItemInput item={item} value={answers[item.id] ?? null} onChange={(a) => set(item.id, a)} />
          {errors[item.id] && <div className="item-error">{errors[item.id]}</div>}
        </div>
      ))}
      <div className="actions">
        {props.backHref && (
          <a className="btn secondary" href={props.backHref}>
            Back
          </a>
        )}
        <button onClick={next} disabled={busy}>
          Next
        </button>
        <span className="muted small">
          {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Couldn't save. Check your connection." : ""}
        </span>
      </div>
    </div>
  );
}

function ItemInput({ item, value, onChange }: { item: ClientItem; value: Answer; onChange: (a: Answer) => void }) {
  const name = `q-${item.id}`;
  switch (item.type) {
    case "instruction":
      return <div className="banner info">{item.text}</div>;

    case "single": {
      const v = value && "value" in value ? value : null;
      return (
        <div role="radiogroup">
          {item.options.map((o) => (
            <label className="choice" key={o.value}>
              <input type="radio" name={name} checked={v?.value === o.value} onChange={() => onChange({ value: o.value, other: v?.other })} />
              {o.label}
            </label>
          ))}
          {item.otherOption && v?.value === item.otherOption && (
            <input type="text" placeholder="Please describe" value={v.other ?? ""} onChange={(e) => onChange({ value: v.value, other: e.target.value })} />
          )}
        </div>
      );
    }

    case "multi": {
      const v = value && "values" in value ? value : { values: [] as string[] };
      const toggle = (opt: string) => {
        let values = v.values.includes(opt) ? v.values.filter((x) => x !== opt) : [...v.values, opt];
        // "Prefer not to say" / "None" can't be combined with other answers.
        const excl = item.exclusiveOptions ?? [];
        if (!v.values.includes(opt)) values = excl.includes(opt) ? [opt] : values.filter((x) => !excl.includes(x));
        onChange({ values, other: v.other });
      };
      return (
        <div>
          {item.options.map((o) => (
            <label className="choice" key={o.value}>
              <input type="checkbox" checked={v.values.includes(o.value)} onChange={() => toggle(o.value)} />
              {o.label}
            </label>
          ))}
          {item.otherOption && v.values.includes(item.otherOption) && (
            <input type="text" placeholder="Please describe" value={v.other ?? ""} onChange={(e) => onChange({ values: v.values, other: e.target.value })} />
          )}
        </div>
      );
    }

    case "text":
      return <input type="text" value={value && "value" in value ? value.value : ""} onChange={(e) => onChange({ value: e.target.value })} />;

    case "textarea":
      return <textarea value={value && "value" in value ? value.value : ""} onChange={(e) => onChange({ value: e.target.value })} />;

    case "date":
      // Stored as a plain YYYY-MM-DD string, never through Date/UTC (README 15.6).
      return (
        <input
          type="date"
          style={{ maxWidth: 220 }}
          value={value && "value" in value ? value.value : ""}
          onChange={(e) => onChange(e.target.value ? { value: e.target.value } : null)}
        />
      );

    case "number":
      return (
        <input
          type="number"
          style={{ maxWidth: 160 }}
          min={item.min}
          max={item.max}
          step={item.step ?? "any"}
          value={value && "number" in value ? value.number : ""}
          onChange={(e) => onChange(e.target.value === "" ? null : { number: Number(e.target.value) })}
        />
      );

    case "likert7": {
      const anchors = item.anchors ?? LIKERT_ANCHORS;
      const v = value && "number" in value ? value.number : null;
      return (
        <div>
          <div className="likert" role="radiogroup">
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <label key={n}>
                <input type="radio" name={name} checked={v === n} onChange={() => onChange({ number: n })} />
                {n}
              </label>
            ))}
          </div>
          <div className="anchors">
            <span>{anchors["1"]}</span>
            <span>{anchors["7"]}</span>
          </div>
        </div>
      );
    }

    case "slider": {
      // Null until moved; no thumb shown before interaction (README 15.6).
      const v = value && "number" in value ? value.number : null;
      const min = item.min ?? 0;
      const max = item.max ?? 100;
      return (
        <div className={`slider-wrap ${v === null ? "untouched" : ""}`}>
          <input
            type="range"
            min={min}
            max={max}
            value={v ?? Math.round((min + max) / 2)}
            onChange={(e) => onChange({ number: Number(e.target.value) })}
            onClick={(e) => v === null && onChange({ number: Number((e.target as HTMLInputElement).value) })}
          />
          <div className="anchors">
            <span>{item.anchors?.[String(min)] ?? min}</span>
            <span>{v === null ? "Click or drag to answer" : v}</span>
            <span>{item.anchors?.[String(max)] ?? max}</span>
          </div>
        </div>
      );
    }
  }
}
