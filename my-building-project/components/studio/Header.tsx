"use client";

import Link from "next/link";
import { FolderOpen, Save, Camera, Sparkles } from "lucide-react";

type Props = {
  inStudio: boolean;
  dirty: boolean;
  busy: boolean;
  onSave: () => void;
  onOpen: () => void;
  onRender: () => void;
};

export default function Header({
  inStudio,
  dirty,
  busy,
  onSave,
  onOpen,
  onRender,
}: Props) {
  return (
    <header className="flex h-[58px] flex-shrink-0 items-center gap-3 border-b border-line/90 bg-[#080e1a]/95 px-5 backdrop-blur-md max-[800px]:h-[54px] max-[800px]:px-3.5">
      <Link href="/" className="group flex items-center gap-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-xl border border-accent/25 bg-accent/10 text-accent shadow-[0_0_20px_rgba(96,165,250,0.12)] transition group-hover:bg-accent/15">
          <Sparkles size={15} />
        </span>
        <span className="font-display text-[22px] font-extrabold tracking-[-1.2px] text-ink max-[800px]:text-[19px]">
          F<span className="text-accent">O</span>RM
        </span>
      </Link>
      <div className="hidden h-5 w-px bg-line/80 md:block" />
      <div className="hidden text-[9px] font-semibold uppercase leading-[1.3] tracking-[1.4px] text-muted md:block max-[1150px]:hidden">
        Architectural Studio
        <small className="block text-[9.5px] font-normal tracking-normal text-muted/75">
          AI design · Human control
        </small>
      </div>

      {inStudio && (
        <>
          <div className="mx-auto flex items-center gap-2 rounded-full border border-line/80 bg-[#0d1526] px-3.5 py-1.5 text-[11px] font-medium text-ink/85 max-[520px]:hidden">
            <span
              className={`h-2 w-2 rounded-full ${
                dirty
                  ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.65)]"
                  : "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.55)]"
              }`}
              title={dirty ? "Unsaved changes" : "Saved"}
            />
            <span>Untitled residence</span>
            <span className="text-[9px] uppercase tracking-[0.9px] text-muted/70">
              {dirty ? "Unsaved" : "Saved"}
            </span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onSave}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line/90 bg-raised/80 px-3 py-1.5 text-[11px] font-medium text-ink/90 transition hover:border-accent/45 hover:bg-[#1a2740]"
            >
              <Save size={13} className="text-muted" />
              <span className="max-[900px]:hidden">Save</span>
            </button>
            <button
              type="button"
              onClick={onOpen}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line/90 bg-raised/80 px-3 py-1.5 text-[11px] font-medium text-ink/90 transition hover:border-accent/45 hover:bg-[#1a2740]"
            >
              <FolderOpen size={13} className="text-muted" />
              <span className="max-[900px]:hidden">Open</span>
            </button>
            <button
              type="button"
              onClick={onRender}
              disabled={busy}
              className={`inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-1.5 text-[11px] font-bold text-accent-ink shadow-[0_4px_18px_rgba(96,165,250,0.28)] transition hover:bg-accent-strong ${
                busy ? "busy-pulse" : ""
              }`}
            >
              <Camera size={13} />
              <span>Render image</span>
            </button>
          </div>
        </>
      )}
    </header>
  );
}
