"use client";

import { useRef } from "react";
import { Image as ImageIcon, Sparkles, Upload, X } from "lucide-react";
import type { StudioConfig, UploadImage } from "@/lib/studio/types";

type Props = {
  config: StudioConfig | null;
  configError: string | null;
  upload: UploadImage | null;
  uploadNote: string;
  busy: boolean;
  onAttach: (file: File) => void;
  onRemoveUpload: () => void;
  onSubmit: (text: string) => void;
  onLoadExample: () => void;
};

export default function Landing({
  config,
  configError,
  upload,
  uploadNote,
  busy,
  onAttach,
  onRemoveUpload,
  onSubmit,
  onLoadExample,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const connection = configError
    ? "○ Local backend unavailable"
    : config
      ? `${config.groq ? "● Groq key loaded" : "○ Groq key missing"} · ${
          config.blender ? "Blender ready" : "Blender missing"
        }`
      : "Checking local services…";

  return (
    <section className="relative flex min-h-[calc(100dvh-68px)] items-center justify-center overflow-hidden px-6 py-10 max-[800px]:min-h-[calc(100dvh-62px)] max-[520px]:px-4">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(ellipse_at_top,rgba(224,184,115,0.12),transparent_65%)]" />
      <div className="pointer-events-none absolute left-1/2 top-20 h-[320px] w-[720px] -translate-x-1/2 rounded-full bg-[#1d3a66]/45 blur-[110px]" />
      <div className="relative w-full max-w-[800px]">
        <p className="mb-4 text-[10px] font-bold uppercase tracking-[2.4px] text-accent">
          Architectural Studio
        </p>
        <h1 className="mb-5 font-display text-[clamp(40px,6vw,70px)] font-extrabold leading-[1.02] tracking-[-2.5px] text-ink">
          Apna ghar,
          <br />
          <span className="bg-gradient-to-r from-accent to-[#a5f3fc] bg-clip-text text-transparent">
            apne alfaaz mein.
          </span>
        </h1>
        <p className="mb-7 max-w-[580px] text-[14px] leading-[1.75] text-muted">
          Plot size, floors, rooms aur pasand batayein. AI brief samjhega; aap
          seedha 3D banwa sakte hain ya pehle editable 2D floor map dekh kar
          phir 3D build kar sakte hain.
        </p>

        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const text = promptRef.current?.value.trim() || "";
            if (upload) {
              if (promptRef.current) promptRef.current.value = "";
              onSubmit(text);
              return;
            }
            if (!text) return;
            if (promptRef.current) promptRef.current.value = "";
            onSubmit(text);
          }}
          className="flex flex-col gap-4"
        >
          <textarea
            ref={promptRef}
            spellCheck={false}
            placeholder="Example: Ek do manzila ghar banao, 10 × 12 metre footprint, 2 bedrooms, 1 bathroom aur 1 kitchen. Warm timber floors, sage walls."
            className="min-h-[170px] w-full resize-y rounded-2xl border border-line bg-[#0c1322]/95 p-5 text-[14px] leading-[1.7] text-ink shadow-[0_20px_60px_rgba(0,0,0,0.35)] outline-none transition placeholder:text-muted/60 focus:border-accent/70 focus:ring-2 focus:ring-accent/15"
          />

          {upload && (
            <div className="flex items-center gap-3 rounded-xl border border-line bg-panel/80 p-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={upload.dataUrl}
                alt="Floor plan preview"
                className="h-16 w-16 rounded-lg bg-white object-contain"
              />
              <span className="min-w-0 flex-1 truncate text-[12px] text-ink/80">
                {upload.name} · {upload.width} × {upload.height} px
              </span>
              <button
                type="button"
                onClick={onRemoveUpload}
                aria-label="Remove floor plan image"
                className="rounded-lg p-2 text-muted transition hover:bg-white/5 hover:text-ink"
              >
                <X size={14} />
              </button>
            </div>
          )}
          {uploadNote && (
            <p role="alert" className="text-[11px] text-red-300">
              {uploadNote}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 max-[520px]:flex-col-reverse">
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onAttach(file);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised/80 px-3 py-2 text-[11px] text-ink/85 transition hover:border-accent/40 hover:bg-[#1c2940]"
              >
                <Upload size={13} /> Floor plan image upload
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onLoadExample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised/80 px-3 py-2 text-[11px] text-ink/85 transition hover:border-accent/40 hover:bg-[#1c2940]"
              >
                <Sparkles size={13} /> Load example
              </button>
            </div>
            <button
              type="submit"
              disabled={busy}
              className={`inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-3 text-[13px] font-bold text-accent-ink shadow-[0_8px_30px_rgba(224,184,115,0.22)] transition hover:bg-accent-strong ${
                busy ? "busy-pulse" : ""
              }`}
            >
              {upload ? "Analyze floor plan" : "Start design"}
              <span className="text-base leading-none">↗</span>
            </button>
          </div>

          <div
            className={`flex items-center gap-2 text-[10px] ${
              configError ? "text-red-300" : "text-emerald-200/70"
            }`}
          >
            <ImageIcon size={12} className="opacity-60" />
            {connection}
          </div>
        </form>

        <p className="mt-5 text-[10px] tracking-[0.3px] text-muted/80">
          One AI request to understand your brief · Local planner for the floor
          map · Aapki choice par Blender 3D model
        </p>
      </div>
    </section>
  );
}
