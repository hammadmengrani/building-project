"use client";

import Link from "next/link";
import { FolderOpen, Save, Camera } from "lucide-react";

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
    <header className="flex h-[68px] flex-shrink-0 items-center gap-3 border-b border-line bg-[#0f172a] px-6 max-[800px]:h-[62px] max-[800px]:px-4">
      <Link href="/" className="flex items-center gap-2">
        <span className="font-display text-[28px] font-extrabold tracking-[-1.5px] text-ink max-[800px]:text-[23px]">
          F<span className="text-accent">O</span>RM
        </span>
        <span className="text-lg font-light text-white/25">/</span>
      </Link>
      <div className="hidden pl-1 text-[9px] font-bold uppercase leading-[1.8] tracking-[1.4px] text-ink/80 md:block max-[1150px]:hidden">
        Architectural Studio
        <small className="block text-[10px] font-normal tracking-normal text-muted">
          AI design. Human control.
        </small>
      </div>
      {inStudio && (
        <>
          <div className="mx-auto flex items-center gap-2 text-[12px] text-ink/70 max-[520px]:hidden">
            Untitled residence
            <span
              className={`text-[9px] ${dirty ? "text-accent" : "text-emerald-500/60"}`}
              title={dirty ? "Unsaved changes" : "Saved"}
            >
              ●
            </span>
          </div>
          <span className="hidden rounded-md border border-[#2c4668] px-2 py-1 text-[8px] uppercase tracking-[1px] text-[#9dc0ea] lg:inline">
            Local workspace
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onSave}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-2 text-[11px] text-ink/90 transition hover:border-accent/50 hover:bg-[#1e2a40]"
            >
              <Save size={13} />{" "}
              <span className="max-[900px]:hidden">Save project</span>
            </button>
            <button
              type="button"
              onClick={onOpen}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-2 text-[11px] text-ink/90 transition hover:border-accent/50 hover:bg-[#1e2a40]"
            >
              <FolderOpen size={13} /> <span className="max-[900px]:hidden">Open</span>
            </button>
            <button
              type="button"
              onClick={onRender}
              disabled={busy}
              className={`inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-[11px] font-bold text-accent-ink transition hover:bg-accent-strong ${
                busy ? "busy-pulse" : ""
              }`}
            >
              <Camera size={13} /> Render image
            </button>
          </div>
        </>
      )}
    </header>
  );
}
