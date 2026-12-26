"use client";

import { Download, X } from "lucide-react";

export default function RenderDialog({
  imageUrl,
  onClose,
}: {
  imageUrl: string;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cycles render"
        className="w-full max-w-[1050px] rounded-2xl border border-line bg-[#101827] p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[16px] font-semibold text-ink">
            Cycles render
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close render dialog"
            className="rounded-lg border border-line bg-raised p-2 text-ink/75 transition hover:border-accent/40 hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl}
          alt="Architectural render"
          className="my-4 block w-full rounded-xl border border-line"
        />
        <a
          href={imageUrl}
          download="residence-render.png"
          className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-[11px] font-bold text-accent-ink transition hover:bg-accent-strong"
        >
          <Download size={13} /> Download image
        </a>
      </div>
    </div>
  );
}
