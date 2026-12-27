"use client";

import { Download, FileSpreadsheet, Loader2, X } from "lucide-react";

export type BoqItem = {
  category?: string;
  item?: string;
  quantity?: number;
  unit?: string;
};

export type BoqReport = {
  disclaimer?: string;
  storeys?: number;
  summary?: Record<string, number>;
  boq_items?: BoqItem[];
  [key: string]: unknown;
};

const SUMMARY_CARDS: { key: string; label: string; unit: string }[] = [
  { key: "total_floor_area_m2", label: "Floor area", unit: "m²" },
  { key: "total_concrete_m3", label: "Concrete", unit: "m³" },
  { key: "cement_bags_50kg", label: "Cement", unit: "bags" },
  { key: "bricks_est", label: "Bricks", unit: "pcs" },
  { key: "steel_kg", label: "Steel", unit: "kg" },
  { key: "door_count", label: "Doors", unit: "nos" },
  { key: "window_count", label: "Windows", unit: "nos" },
  { key: "total_electrical_conduit_m", label: "Conduit", unit: "m" },
  { key: "total_plumbing_pipe_m", label: "Plumbing", unit: "m" },
  { key: "total_line_items", label: "Line items", unit: "" },
];

function formatQuantity(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return Number.isInteger(value)
    ? value.toLocaleString("en-US")
    : value.toFixed(2).replace(/\.00$/, "");
}

export default function BoqDialog({
  report,
  loading,
  error,
  downloading,
  onClose,
  onDownloadCsv,
}: {
  report: BoqReport | null;
  loading: boolean;
  error: string | null;
  downloading: boolean;
  onClose: () => void;
  onDownloadCsv: () => void;
}) {
  const summary = report?.summary || {};
  const items = report?.boq_items || [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="BOQ and BOM concept estimate"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[86dvh] w-full max-w-[980px] flex-col overflow-hidden rounded-2xl border border-line bg-[#101827] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 font-display text-[16px] font-semibold text-ink">
              <FileSpreadsheet size={16} className="text-accent" /> BOQ / BOM
            </h2>
            <p className="mt-0.5 text-[10px] text-muted">
              Concept quantity estimate — validated scene geometry se calculate
              kiya gaya hai.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close BOQ dialog"
            className="rounded-lg border border-line bg-raised p-2 text-ink/75 transition hover:border-accent/40 hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading && (
            <div className="flex min-h-[220px] items-center justify-center gap-2 text-[11px] text-muted">
              <Loader2 size={14} className="animate-spin text-accent" /> BOQ
              calculate ho raha hai…
            </div>
          )}

          {!loading && error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[11px] text-red-200">
              {error}
            </div>
          )}

          {!loading && !error && report && (
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {SUMMARY_CARDS.map((card) => (
                  <div
                    key={card.key}
                    className="rounded-xl border border-line/80 bg-[#0b1322] px-3 py-2.5"
                  >
                    <div className="text-[9px] uppercase tracking-[0.8px] text-muted">
                      {card.label}
                    </div>
                    <div className="mt-1 font-mono text-[14px] font-semibold text-ink">
                      {formatQuantity(summary[card.key])}
                      {card.unit ? (
                        <span className="ml-1 text-[9px] font-normal text-muted">
                          {card.unit}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto rounded-xl border border-line/80">
                <table className="w-full min-w-[560px] border-collapse text-left text-[10px]">
                  <thead className="bg-[#0b1322] text-[9px] uppercase tracking-[0.8px] text-muted">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Category</th>
                      <th className="px-3 py-2 font-semibold">Item</th>
                      <th className="px-3 py-2 text-right font-semibold">
                        Quantity
                      </th>
                      <th className="px-3 py-2 font-semibold">Unit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {items.map((item, index) => (
                      <tr
                        key={`${item.category || "item"}-${item.item || index}-${index}`}
                        className="bg-[#0e1729]/60 hover:bg-[#14203a]/80"
                      >
                        <td className="whitespace-nowrap px-3 py-1.5 text-[9px] text-accent/90">
                          {item.category || "Other"}
                        </td>
                        <td className="px-3 py-1.5 text-ink/85">
                          {item.item || "-"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono text-ink">
                          {formatQuantity(item.quantity)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-muted">
                          {item.unit || ""}
                        </td>
                      </tr>
                    ))}
                    {items.length === 0 && (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-3 py-6 text-center text-[10px] text-muted"
                        >
                          Koi BOQ line item nahi mila.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {report.disclaimer && (
                <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[9.5px] leading-relaxed text-amber-100/85">
                  {report.disclaimer}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
          <span className="text-[9.5px] text-muted">
            {report?.storeys ? `${report.storeys} storey` : "Concept estimate"}
          </span>
          <button
            type="button"
            disabled={!report || loading || downloading}
            onClick={onDownloadCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-[10.5px] font-bold text-accent-ink transition hover:bg-accent-strong disabled:opacity-40"
          >
            {downloading ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Download size={12} />
            )}
            {downloading ? "Downloading…" : "Download CSV"}
          </button>
        </div>
      </div>
    </div>
  );
}
