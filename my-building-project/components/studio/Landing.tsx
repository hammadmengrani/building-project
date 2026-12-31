"use client";

import { useRef } from "react";
import Image from "next/image";
import {
  ArrowRight,
  Check,
  FileImage,
  House,
  Layers2,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type { StudioConfig, UploadImage } from "@/lib/studio/types";
import { requireLogin } from "@/lib/studio/session";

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

const samples = [
  "Ek 30 × 40 ft ka single-storey ghar, 3 bedrooms, lounge aur front par parking ke sath.",
  "Design a bright two-storey family home with a courtyard, warm timber and a rooftop terrace.",
  "Modern 2-bedroom home, open kitchen, generous lounge and a quiet garden-facing bedroom.",
];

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
  const pickFile = () => {
    if (requireLogin()) inputRef.current?.click();
  };
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const connection = configError
    ? "Local backend unavailable"
    : config
      ? `${config.groq ? "AI ready" : "AI key missing"} · ${config.blender ? "Blender ready" : "Blender missing"}`
      : "Checking local services…";

  const applySample = (sample: string) => {
    if (promptRef.current) {
      promptRef.current.value = sample;
      promptRef.current.focus();
    }
  };

  return (
    <section className="flex min-h-[calc(100dvh-62px)] bg-[#f3eee6] max-[800px]:min-h-[calc(100dvh-56px)]">
      <aside className="atelier-sidebar relative flex w-[194px] flex-shrink-0 flex-col border-r border-line bg-[#f7f2e9] px-4 py-6">
        <div className="mb-8 flex items-center gap-2.5 px-1">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-white">
            <House size={20} />
          </span>
          <span className="font-display text-[14px] font-bold leading-tight text-ink">
            Apna Ghar<span className="block font-medium text-muted">Studio</span>
          </span>
        </div>
        <p className="mb-2 px-2 text-[9px] font-bold uppercase tracking-[1.5px] text-muted">Workspace</p>
        <nav className="grid gap-1">
          <a href="#home" aria-current="page" className="atelier-nav flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[11px] font-semibold">
            <House size={15} /> Home
          </a>
          <button type="button" onClick={pickFile} className="atelier-nav flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[11px] font-medium">
            <FileImage size={15} /> Upload a plan
          </button>
          <button type="button" onClick={onLoadExample} disabled={busy} className="atelier-nav flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[11px] font-medium">
            <Layers2 size={15} /> Open example
          </button>
        </nav>
        <div className="mt-auto overflow-hidden rounded-2xl border border-[#d9cfbd] bg-[#eee5d6] p-3">
          <svg className="atelier-sidebar-art h-[112px] w-full" viewBox="0 0 150 112" fill="none" aria-hidden="true">
            <path d="M12 95h126M29 94V54l40-28 42 28v40M44 94V63h50v31M55 94V75h27v19M18 95V70l12-8v33M113 95V61l18 10v24M23 55l46-33 47 33M35 49V38h13v2" stroke="currentColor" strokeWidth="1.4" />
            <path d="M103 96c3-12 8-17 14-20M123 96c0-11 3-17 8-22M10 97c4-10 8-15 13-18" stroke="currentColor" strokeWidth="1.1" />
          </svg>
          <p className="text-[10px] font-semibold text-[#484b42]">From your idea to a home</p>
          <p className="mt-1 text-[9px] leading-relaxed text-[#77766c]">Brief, floor plan, furnished 3D view — in one studio.</p>
        </div>
      </aside>

      <div id="home" className="min-w-0 flex-1 overflow-hidden">
        <div className="relative min-h-[475px] overflow-hidden border-b border-[#d9cfbd]">
          <Image
            src="/Modern Luxury Villa at Sunset.png"
            alt=""
            width={1672}
            height={941}
            priority
            sizes="(max-width: 800px) 100vw, 80vw"
            className="absolute right-0 top-[5%] h-[90%] w-[52%] object-cover object-center"
          />
          <div className="atelier-hero-art absolute inset-0" />
          <div className="relative z-[1] mx-auto flex min-h-[475px] max-w-[1510px] items-center px-[clamp(24px,4vw,64px)] py-8">
            <div className="w-full max-w-[590px]">
              <p className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[2px] text-accent">
                <span className="h-px w-7 bg-[#c97850]" /> Your home, thoughtfully designed
              </p>
              <h1 className="atelier-serif mb-3 text-[clamp(42px,5vw,68px)] leading-[.98] text-[#292c27]">
                Design your dream home <span className="text-accent">with AI.</span>
              </h1>
              <p className="mb-6 max-w-[510px] text-[13px] leading-[1.7] text-[#595b53]">
                Plot, rooms aur apni pasand batayein. Brief review karein, 2D plan edit karein, phir ghar ko 3D mein explore karein.
              </p>

              <form
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  const text = promptRef.current?.value.trim() || "";
                  // Checked before clearing, so a visitor keeps what they typed.
                  if ((upload || text) && requireLogin()) {
                    if (promptRef.current) promptRef.current.value = "";
                    onSubmit(text);
                  }
                }}
                className="atelier-card rounded-2xl p-2.5"
              >
                <label htmlFor="home-brief" className="mb-1.5 flex items-center gap-2 px-2 text-[10px] font-semibold uppercase tracking-[1px] text-[#77766c]">
                  <Sparkles size={13} className="text-accent" /> Describe your home
                </label>
                <textarea
                  id="home-brief"
                  ref={promptRef}
                  spellCheck={false}
                  placeholder="Example: 30 × 40 ft plot, 3 bedrooms, lounge, open kitchen…"
                  className="min-h-[91px] w-full resize-y border-0 bg-transparent px-2 py-1.5 text-[13px] leading-[1.65] text-ink outline-none placeholder:text-[#929087]"
                />
                {upload && (
                  <div className="mb-2 flex items-center gap-2 rounded-xl border border-line bg-white/65 p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={upload.dataUrl} alt="Floor plan preview" className="h-12 w-12 rounded-lg bg-white object-contain" />
                    <span className="min-w-0 flex-1 truncate text-[10px] text-ink/75">{upload.name} · {upload.width} × {upload.height} px</span>
                    <button type="button" onClick={onRemoveUpload} aria-label="Remove floor plan image" className="rounded-lg p-1.5 text-muted hover:bg-raised"><X size={14} /></button>
                  </div>
                )}
                {uploadNote && <p role="alert" className="px-2 pb-2 text-[10px] text-red-700">{uploadNote}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/80 px-1 pt-2">
                  <div className="flex items-center gap-2">
                    <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) onAttach(file); event.target.value = ""; }} />
                    <button type="button" disabled={busy} onClick={pickFile} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-2 text-[10px] font-medium text-ink transition hover:bg-raised"><Upload size={13} /> Upload floor plan</button>
                    <button type="button" disabled={busy} onClick={onLoadExample} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-2 text-[10px] font-medium text-ink transition hover:bg-raised"><Layers2 size={13} /> Load example</button>
                  </div>
                  <button type="submit" disabled={busy} className={`inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-accent-strong ${busy ? "busy-pulse" : ""}`}>
                    {upload ? "Analyze plan" : "Generate plan"}<ArrowRight size={14} />
                  </button>
                </div>
              </form>

              <div className="mt-3 flex items-center gap-2 text-[9px] text-[#72736b]">
                <span className={`h-2 w-2 rounded-full ${configError ? "bg-red-500" : config?.groq && config.blender ? "bg-emerald-600" : "bg-amber-500"}`} />
                {connection}
              </div>
            </div>

          </div>
        </div>

        <div className="mx-auto grid max-w-[1510px] gap-8 px-[clamp(24px,4vw,64px)] py-6 xl:grid-cols-[minmax(0,1fr)_330px]">
          <section>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div><p className="mb-1 text-[9px] font-bold uppercase tracking-[1.7px] text-[#c97850]">Get started</p><h2 className="atelier-serif text-[24px] text-ink">A few ways to begin</h2></div>
              <span className="hidden text-[10px] text-muted sm:block">Choose a brief to prefill the composer</span>
            </div>
            <div className="grid gap-2.5 md:grid-cols-3">
              {samples.map((sample, index) => (
                <button key={sample} type="button" onClick={() => applySample(sample)} className="atelier-card group rounded-xl p-3 text-left transition hover:-translate-y-0.5 hover:border-accent/50">
                  <span className="mb-2 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#e8eee5] text-accent"><span className="text-[10px] font-bold">0{index + 1}</span></span>
                  <span className="block line-clamp-2 text-[10px] leading-relaxed text-ink/85">{sample}</span>
                  <span className="mt-2 inline-flex items-center gap-1 text-[9px] font-semibold text-accent">Use this brief <ArrowRight size={11} /></span>
                </button>
              ))}
            </div>
          </section>

          <section className="atelier-card rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-[11px] font-bold text-ink">Your design journey</h2><span className="rounded-full bg-[#e8eee5] px-2 py-1 text-[8px] font-semibold text-accent">3 steps</span></div>
            <ol className="grid gap-3">
              <JourneyStep number="1" title="Describe your idea" detail="Plot size, rooms and preferences" done />
              <JourneyStep number="2" title="Review AI brief" detail="Confirm assumptions and room details" active />
              <JourneyStep number="3" title="Edit & visualize" detail="Fine-tune the 2D plan and explore in 3D" />
            </ol>
            <p className="mt-3 border-t border-line pt-3 text-[9px] leading-relaxed text-muted">The studio keeps your plan editable, with design chat, materials, lighting, services and export tools.</p>
          </section>
        </div>
      </div>
    </section>
  );
}

function JourneyStep({ number, title, detail, done, active }: { number: string; title: string; detail: string; done?: boolean; active?: boolean }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className={`mt-0.5 grid h-5 w-5 flex-shrink-0 place-items-center rounded-full text-[9px] font-bold ${done ? "bg-accent text-white" : active ? "bg-[#c97850] text-white" : "border border-[#bdb3a5] text-[#746f66]"}`}>{done ? <Check size={12} /> : number}</span>
      <div><p className="text-[10px] font-semibold text-ink">{title}</p><p className="mt-0.5 text-[9px] text-muted">{detail}</p></div>
    </li>
  );
}
