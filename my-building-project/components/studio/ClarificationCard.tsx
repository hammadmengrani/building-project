"use client";

import { useRef, useState } from "react";
import type { ClarificationQuestion } from "@/lib/studio/types";

type Props = {
  text: string;
  questions: ClarificationQuestion[];
  disabled?: boolean;
  onSubmit: (answers: Record<string, string>, summary: string) => void;
};

type AnswerState = {
  optionIndex: number | null;
  customMode: boolean;
  custom: string;
};

function initialAnswer(question: ClarificationQuestion): AnswerState {
  if (!question.options.length) {
    return { optionIndex: null, customMode: true, custom: "" };
  }
  const recommended = question.options.findIndex((option) => option.recommended);
  return {
    optionIndex: recommended >= 0 ? recommended : 0,
    customMode: false,
    custom: "",
  };
}

function selectedValue(question: ClarificationQuestion, state: AnswerState) {
  if (!state.customMode && state.optionIndex !== null) {
    return question.options[state.optionIndex]?.value || "";
  }
  return state.custom.trim();
}

function displayAnswer(question: ClarificationQuestion, state: AnswerState) {
  if (!state.customMode && state.optionIndex !== null) {
    return question.options[state.optionIndex]?.label || "";
  }
  const value = state.custom.trim();
  const unit = question.unit?.trim();
  if (
    question.kind === "number" &&
    unit &&
    value &&
    !value.toLowerCase().endsWith(unit.toLowerCase())
  ) {
    return `${value} ${unit}`;
  }
  return value;
}

export default function ClarificationCard({
  text,
  questions,
  disabled = false,
  onSubmit,
}: Props) {
  const [answers, setAnswers] = useState<Record<string, AnswerState>>(() =>
    Object.fromEntries(
      questions.map((question) => [question.id, initialAnswer(question)]),
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const updateAnswer = (questionId: string, patch: Partial<AnswerState>) => {
    setAnswers((previous) => ({
      ...previous,
      [questionId]: {
        ...(previous[questionId] || {
          optionIndex: null,
          customMode: false,
          custom: "",
        }),
        ...patch,
      },
    }));
    setError(null);
  };

  const submit = () => {
    if (disabled || submitted) return;
    const errors: string[] = [];
    const rawAnswers: Record<string, string> = {};
    const lines: string[] = [];
    for (const question of questions) {
      const state = answers[question.id] || initialAnswer(question);
      const value = selectedValue(question, state);
      if (!value) {
        errors.push(`${question.label}: jawab select karein ya type karein.`);
        continue;
      }
      if (question.kind === "number") {
        const numeric = Number(value);
        if (!Number.isFinite(numeric) || numeric <= 0) {
          errors.push(`${question.label}: positive number likhein.`);
          continue;
        }
      }
      rawAnswers[question.id] = value;
      lines.push(`- ${question.label}: ${displayAnswer(question, state)}`);
    }
    if (errors.length) {
      setError(errors[0]);
      return;
    }
    setError(null);
    setSubmitted(true);
    onSubmit(rawAnswers, lines.join("\n"));
  };

  const locked = disabled || submitted;

  return (
    <div className="grid gap-2 rounded-xl border border-line bg-panel p-3 shadow-sm">
      <strong className="font-display text-[13px] leading-snug text-ink">
        Kuch details confirm karein
      </strong>
      <p className="text-[11px] leading-relaxed text-ink/65">{text}</p>
      <p className="rounded-r-md border-l-2 border-accent/60 bg-black/20 px-2 py-2 text-[11px] leading-relaxed text-ink/65">
        Har cheez ke liye A/B/C options me se choose karein ya D me apna
        jawab type karein. Sab answers ek saath submit honge.
      </p>

      {questions.map((question) => {
        const state = answers[question.id] || initialAnswer(question);
        const hasOptions = question.options.length > 0;
        const showCustom = question.allow_custom !== false;
        const unit = question.unit?.trim();
        return (
          <section
            key={question.id}
            className="grid gap-1.5 rounded-lg border border-white/10 bg-raised/45 p-2.5"
          >
            <div className="grid gap-0.5">
              <strong className="text-[12px] font-semibold text-ink/90">
                {question.label}
                {unit ? ` (${unit})` : ""}
              </strong>
              {question.question && question.question !== question.label ? (
                <small className="text-[11px] leading-relaxed text-muted">
                  {question.question}
                </small>
              ) : null}
            </div>

            {hasOptions && (
              <div className="grid gap-1.5">
                {question.options.map((option, index) => {
                  const selected =
                    !state.customMode && state.optionIndex === index;
                  return (
                    <button
                      key={`${question.id}-${index}`}
                      type="button"
                      disabled={locked}
                      aria-pressed={selected}
                      onClick={() =>
                        updateAnswer(question.id, {
                          optionIndex: index,
                          customMode: false,
                        })
                      }
                      className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        selected
                          ? "border-accent/70 bg-accent/15"
                          : option.recommended
                            ? "border-accent/35 bg-accent/[0.06] hover:border-accent/60"
                            : "border-line bg-raised/70 hover:border-accent/40 hover:bg-[#1c2940]"
                      }`}
                    >
                      <span
                        className={`grid h-6 w-6 flex-shrink-0 place-items-center rounded-md text-[12px] font-bold ${
                          selected
                            ? "bg-accent text-accent-ink"
                            : "bg-accent/15 text-accent"
                        }`}
                      >
                        {String.fromCharCode(65 + index)}
                      </span>
                      <span className="grid min-w-0 gap-0.5">
                        <strong className="text-[12px] font-semibold text-ink/90">
                          {option.label}
                          {option.recommended ? " · Recommended" : ""}
                        </strong>
                        {option.detail ? (
                          <small className="text-[11px] leading-relaxed text-muted">
                            {option.detail}
                          </small>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {showCustom && (
              <div className="grid gap-1">
                <button
                  type="button"
                  disabled={locked}
                  aria-pressed={state.customMode}
                  onClick={() => {
                    updateAnswer(question.id, {
                      optionIndex: null,
                      customMode: true,
                    });
                    requestAnimationFrame(() =>
                      inputRefs.current[question.id]?.focus(),
                    );
                  }}
                  className={`w-full rounded-lg border px-2.5 py-2 text-left text-[12px] transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    state.customMode
                      ? "border-accent/70 bg-accent/10 text-ink"
                      : "border-dashed border-white/15 text-ink/75 hover:border-accent/40 hover:text-ink"
                  }`}
                >
                  {String.fromCharCode(65 + (hasOptions ? question.options.length : 0))}
                  &nbsp; Apna jawab type karein
                </button>
                {state.customMode && (
                  <div className="flex items-center gap-2">
                    <input
                      ref={(element) => {
                        inputRefs.current[question.id] = element;
                      }}
                      type={question.kind === "number" ? "number" : "text"}
                      inputMode={question.kind === "number" ? "decimal" : undefined}
                      step={question.kind === "number" ? "any" : undefined}
                      min={question.kind === "number" ? "0" : undefined}
                      disabled={locked}
                      value={state.custom}
                      onChange={(event) =>
                        updateAnswer(question.id, { custom: event.target.value })
                      }
                      placeholder={
                        unit ? `Apna jawab (${unit})` : "Apna jawab likhein…"
                      }
                      aria-label={`${question.label} apna jawab`}
                      className="min-w-0 flex-1 rounded-lg border border-line bg-[#0c1322] px-2.5 py-2 text-[12px] text-ink outline-none transition placeholder:text-muted/75 focus:border-accent/60 disabled:opacity-60"
                    />
                    {unit ? (
                      <span className="text-[11px] font-semibold text-muted">
                        {unit}
                      </span>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}

      {error && (
        <p role="alert" className="text-[11px] leading-relaxed text-red-300">
          {error}
        </p>
      )}

      <button
        type="button"
        disabled={locked}
        onClick={submit}
        className="w-full rounded-lg bg-accent px-3 py-2 text-[12px] font-bold text-accent-ink transition hover:bg-accent-strong disabled:cursor-wait disabled:opacity-60"
      >
        {submitted ? "Jawab bheje ja rahe hain…" : "Jawab dein aur continue karein"}
      </button>
    </div>
  );
}
