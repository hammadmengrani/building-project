"use client";

import Link from "next/link";
import { FolderOpen, Save, Camera, House } from "lucide-react";
import AccountMenu from "./AccountMenu";
import type { ProjectActions } from "./ProjectsDialog";

type Props = {
  inStudio: boolean;
  dirty: boolean;
  busy: boolean;
  onSave: () => void;
  onOpen: () => void;
  onRender: () => void;
  projects: Omit<ProjectActions, "busy">;
};

export default function Header({
  inStudio,
  dirty,
  busy,
  onSave,
  onOpen,
  onRender,
  projects,
}: Props) {
  return (
    <header className="sticky top-0 z-30 flex h-[62px] flex-shrink-0 items-center gap-3 border-b border-line bg-panel px-5 max-[800px]:h-[56px] max-[800px]:px-3.5">
      <Link href="/" className="group flex items-center gap-2.5">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-white shadow-sm transition group-hover:bg-accent-strong">
          <House size={19} strokeWidth={1.8} />
        </span>
        <span className="font-display text-[16px] font-bold leading-[1.1] tracking-[-0.3px] text-ink max-[800px]:text-[15px]">
          Apna Ghar <span className="block font-medium text-muted">Studio</span>
        </span>
      </Link>
      <div className="hidden h-5 w-px bg-line/80 md:block" />
      <div className="hidden text-[9px] font-semibold uppercase leading-[1.3] tracking-[1.4px] text-muted md:block max-[1150px]:hidden">
        HOME DESIGN STUDIO
        <small className="block text-[9.5px] font-normal tracking-normal text-muted/75">
          Describe · Plan · Visualize
        </small>
      </div>

      {inStudio && (
        <>
          <div className="mx-auto flex items-center gap-2 rounded-full border border-line bg-raised/60 px-3.5 py-1.5 text-[11px] font-medium text-ink/85 max-[520px]:hidden">
            <span
              className={`h-2 w-2 rounded-full ${
                dirty
                  ? "bg-amber-500"
                  : "bg-emerald-600"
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-[11px] font-medium text-ink/90 transition hover:border-accent/45 hover:bg-raised"
            >
              <Save size={13} className="text-muted" />
              <span className="max-[900px]:hidden">Save</span>
            </button>
            <button
              type="button"
              onClick={onOpen}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-[11px] font-medium text-ink/90 transition hover:border-accent/45 hover:bg-raised"
            >
              <FolderOpen size={13} className="text-muted" />
              <span className="max-[900px]:hidden">Open</span>
            </button>
            <button
              type="button"
              onClick={onRender}
              disabled={busy}
              className={`inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[11px] font-bold text-accent-ink shadow-sm transition hover:bg-accent-strong ${
                busy ? "busy-pulse" : ""
              }`}
            >
              <Camera size={13} />
              <span>Render image</span>
            </button>
          </div>
        </>
      )}

      <div className={inStudio ? "" : "ml-auto"}>
        <AccountMenu {...projects} busy={busy} />
      </div>
    </header>
  );
}
