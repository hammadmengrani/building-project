"use client";

import { useState } from "react";

const B_PROMPT =
  "Keep the current footprint, rooms, and L-shaped layout. Ask me which specific room minimum_area or minimum_width values I want to reduce; do not reduce any minimum without my explicit values.";
const C_PROMPT =
  "Keep all required rooms and minimum sizes. Propose a different feasible building shape or courtyard orientation within the current footprint, and explain any trade-off before asking me to confirm. Do not silently change room requirements.";

type Props = {
  detail: string;
  showRecommended: boolean;
  onOptionA: () => void;
  onPrompt: (prompt: string) => void;
  onCustom: () => void;
};

export default function LayoutSuggestions({
  detail,
  showRecommended,
  onOptionA,
  onPrompt,
  onCustom,
}: Props) {
  const [disabled, setDisabled] = useState(false);
  const choices: [string, string, string, (() => void) | null][] = [
    [
      "A",
      "Required area barhayein",
      "Click karein: verified building/plot width × depth dikhaya jayega.",
      onOptionA,
    ],
    [
      "B",
      "Minimum sizes adjust karein",
      "Footprint same rakhein; sirf meri batayi hui rooms ki minimums revise karein.",
      () => onPrompt(B_PROMPT),
    ],
    [
      "C",
      "Layout alternative dekhein",
      "Room sizes rakhein; courtyard orientation ya building shape ka alternative suggest karein.",
      () => onPrompt(C_PROMPT),
    ],
  ];

  return (
    <div className="grid gap-2 rounded-xl border border-[#2b4a6b] bg-gradient-to-br from-[#13233a] to-[#101827] p-3">
      <strong className="font-display text-[13px] leading-snug text-[#dbeafe]">
        Is layout ko fit karne ke liye aap kya prefer karenge?
      </strong>
      <p className="text-[11px] leading-relaxed text-ink/65">
        Requested requirements ko khud se kam nahi karunga. Planner se locally
        verified change chunein; build se pehle updated brief confirm karenge.
      </p>
      <p className="rounded-r-md border-l-2 border-accent/60 bg-black/20 px-2 py-2 text-[11px] leading-relaxed text-ink/65">
        {detail}
      </p>
      <div className="grid gap-1.5">
        {choices
          .filter(([letter]) => showRecommended || letter !== "A")
          .map(([letter, title, caption, action]) => (
            <button
              key={letter}
              type="button"
              disabled={disabled}
              onClick={() => {
                if (!action) return;
                setDisabled(true);
                action();
              }}
              className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition disabled:cursor-wait disabled:opacity-50 ${
                letter === "A"
                  ? "border-accent/40 bg-accent/[0.08] hover:border-accent/70"
                  : "border-line bg-raised/70 hover:border-accent/40 hover:bg-[#1c2940]"
              }`}
            >
              <span className="grid h-6 w-6 flex-shrink-0 place-items-center rounded-md bg-accent/15 text-[12px] font-bold text-accent">
                {letter}
              </span>
              <span className="grid min-w-0 gap-0.5">
                <strong className="text-[12px] font-semibold text-ink/90">
                  {title}
                  {letter === "A" ? " · Recommended" : ""}
                </strong>
                <small className="text-[11px] leading-relaxed text-muted">
                  {caption}
                </small>
              </span>
            </button>
          ))}
        <button
          type="button"
          disabled={disabled}
          onClick={onCustom}
          className="w-full rounded-lg border border-dashed border-white/15 px-2.5 py-2 text-left text-[12px] text-ink/75 transition hover:border-accent/40 hover:text-ink"
        >
          D&nbsp; Apna solution type karein
        </button>
      </div>
    </div>
  );
}
