"use client";

import { useState } from "react";
import { Home, Layers, Ruler, Box, Info, ChevronDown } from "lucide-react";
import type { Brief, Packet, Scene } from "@/lib/studio/types";

type Props = {
  packet: Packet;
  previous: Scene | null;
  onConfirm: (brief: Brief, previous: Scene | null) => void;
  onFloorMap: (brief: Brief, previous: Scene | null) => void;
  onEdit: () => void;
};

export default function BriefReview({
  packet,
  previous,
  onConfirm,
  onFloorMap,
  onEdit,
}: Props) {
  const brief = packet?.brief;
  const [notesOpen, setNotesOpen] = useState(false);

  const details: [string, string, string][] = [];
  if (brief) {
    if (brief.site) {
      const siteParts: string[] = [];
      if (brief.site.pool_width)
        siteParts.push(
          `Pool ${brief.site.pool_width} × ${brief.site.pool_depth} m`,
        );
      if (brief.site.parking_spaces)
        siteParts.push(`${brief.site.parking_spaces} parking`);
      if (brief.site.park_area)
        siteParts.push(`${brief.site.park_area} m² landscaping`);
      if (brief.site.width || brief.site.depth)
        siteParts.push(
          `Plot ${brief.site.width || "auto"} × ${brief.site.depth || "auto"} m`,
        );
      if (siteParts.length) details.push(["Site & outdoor", "◆", siteParts.join(" · ")]);
    }
    if (brief.architecture) {
      const architecture = brief.architecture;
      const features = [
        architecture.entrance_style && `${architecture.entrance_style} entrance`,
        architecture.porch_width &&
          architecture.porch_depth &&
          `porch ${architecture.porch_width} × ${architecture.porch_depth} m`,
        architecture.parapet_profile && `${architecture.parapet_profile} parapet`,
        architecture.pergola && "open pergola",
        architecture.screens && `${architecture.screen_spacing} m screen spacing`,
        architecture.window_ratio != null &&
          `windows ${architecture.window_ratio} ratio`,
      ].filter(Boolean);
      if (features.length)
        details.push(["Architecture", "▧", features.join(" · ")]);
    }
    if (brief.interior_style)
      details.push(["Interior style", "✧", String(brief.interior_style)]);

    const materialEntries: string[] = [];
    const scopes: [string, Record<string, any> | undefined][] = [
      ["Overall", brief.materials],
      ...(brief.rooms || []).map(
        (room: Record<string, any>) =>
          [room.name, room.materials] as [string, Record<string, any> | undefined],
      ),
    ];
    for (const [scope, palette] of scopes) {
      if (!palette) continue;
      for (const [role, material] of Object.entries(palette)) {
        if (material?.finish)
          materialEntries.push(`${scope} ${role}: ${material.finish}`);
      }
    }
    if (materialEntries.length)
      details.push(["Material finishes", "◉", materialEntries.join(" · ")]);
  }

  const notes = [...(packet?.assumptions || []), ...(packet?.unsupported || [])];

  const renderFloor = (floorName: string, rooms: Record<string, any>[]) => (
    <section
      key={floorName}
      className="min-w-0 rounded-lg border border-white/8 bg-[#0f172a] p-2.5"
    >
      <h4 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-ink/90">
        <span className="grid h-5 w-5 place-items-center rounded-md bg-accent/10 text-accent">
          <Layers size={11} />
        </span>
        {floorName} · {rooms.length} spaces
      </h4>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-[12px] leading-[1.45]">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wide text-muted/80">
              <th className="w-[39%] pb-1.5 pt-0 font-semibold">Room</th>
              <th className="w-[37%] pb-1.5 pt-0 font-semibold">
                Target / min area
              </th>
              <th className="w-[24%] pb-1.5 pt-0 font-semibold">Min width</th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((room, index) => (
              <tr key={String(room.id ?? index)} className="border-t border-white/6 align-top">
                <th className="py-1.5 pr-1 text-left font-semibold text-ink/85">
                  {room.name}
                  {Array.isArray(room.furniture) && room.furniture.length > 0 && (
                    <small className="mt-0.5 block text-[10px] font-normal text-muted">
                      Furniture ·{" "}
                      {room.furniture
                        .map((kind: string) => String(kind).replaceAll("_", " "))
                        .join(", ")}
                    </small>
                  )}
                  {room.attached_to && (
                    <small className="mt-0.5 block text-[10px] font-normal text-[#8ab4e8]">
                      ↳ attached to{" "}
                      {rooms.find((candidate) => candidate.id === room.attached_to)
                        ?.name || room.attached_to}
                    </small>
                  )}
                </th>
                <td className="py-1.5 pr-1 text-ink/75">
                  {room.minimum_area != null
                    ? `${room.target_area} / ${room.minimum_area} m²`
                    : `${room.target_area} m² target`}
                </td>
                <td className="py-1.5 text-[#93c5fd]">
                  {room.minimum_width != null
                    ? `${room.minimum_width} m`
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );

  return (
    <div className="grid gap-2.5 rounded-xl border border-[#274468] bg-gradient-to-br from-[#101b30] to-[#0d1424] p-3 shadow-[0_10px_28px_rgba(0,0,0,0.25)]">
      <div className="flex items-center gap-2.5 border-b border-white/8 pb-2.5">
        <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl border border-accent/35 bg-accent/10 text-accent">
          <Home size={16} />
        </span>
        <span className="grid min-w-0 gap-0.5">
          <strong className="font-display text-[14px] font-semibold text-[#e8f1ff]">
            Design brief ready
          </strong>
          <small className="text-[12px] text-muted">
            Build se pehle requirements review karein
          </small>
        </span>
        <span className="ml-auto rounded-full border border-accent/30 bg-accent/10 px-2 py-1 text-[10px] font-bold tracking-[0.6px] text-accent">
          REVIEW
        </span>
      </div>

      {packet?.message && (
        <p className="text-[12px] leading-relaxed text-ink/75">
          {String(packet.message)}
        </p>
      )}

      {brief && (
        <>
          <div className="grid grid-cols-3 gap-1.5">
            <OverviewItem
              icon={<Ruler size={11} />}
              label="Footprint"
              value={`${brief.width} × ${brief.depth} m`}
            />
            <OverviewItem
              icon={<Layers size={11} />}
              label="Floors"
              value={`${brief.storeys}`}
            />
            <OverviewItem
              icon={<Box size={11} />}
              label="Layout"
              value={`${brief.shape}${
                brief.shape === "L"
                  ? ` · ${brief.courtyard_corner || "rear-right"}`
                  : ""
              }`}
            />
          </div>

          {renderFloor("Ground floor", brief.rooms || [])}
          {(brief.upper_floors || []).map((group: Record<string, any>) =>
            renderFloor(
              `Upper floor${group.levels.length > 1 ? "s" : ""} ${group.levels
                .map((level: number) => level + 1)
                .join(", ")}`,
              group.rooms || [],
            ),
          )}

          {details.length > 0 && (
            <section className="grid gap-2 rounded-lg border border-white/8 bg-[#0f172a] p-2.5">
              {details.map(([label, icon, value]) => (
                <div key={label} className="flex items-start gap-2">
                  <span className="grid h-5 w-5 flex-shrink-0 place-items-center rounded-md bg-accent/10 text-[12px] text-accent">
                    {icon}
                  </span>
                  <span className="grid min-w-0 gap-0.5">
                    <small className="text-[11px] text-muted">{label}</small>
                    <strong className="break-words text-[12px] font-medium leading-relaxed text-ink/75">
                      {value}
                    </strong>
                  </span>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      {notes.length > 0 && (
        <div className="rounded-lg border border-white/8 bg-[#0f172a] px-2.5 py-2">
          <button
            type="button"
            onClick={() => setNotesOpen((open) => !open)}
            className="flex w-full items-center gap-1.5 text-left text-[11px] text-[#a5c8f5]"
          >
            <Info size={11} />
            {packet.unsupported?.length
              ? "Notes & unsupported requests"
              : "Planning notes"}
            <ChevronDown
              size={11}
              className={`ml-auto transition ${notesOpen ? "rotate-180" : ""}`}
            />
          </button>
          {notesOpen && (
            <div className="mt-2 grid gap-1.5">
              {notes.map((note, index) => (
                <p key={index} className="text-[12px] leading-relaxed text-ink/65">
                  {note}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {brief && (
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onConfirm(brief, previous)}
            className="rounded-lg bg-accent px-3 py-2 text-[12px] font-bold text-accent-ink transition hover:bg-accent-strong"
          >
            {previous ? "Seedha 3D update karo" : "Seedha 3D banao"}
          </button>
          <button
            type="button"
            onClick={() => onFloorMap(brief, previous)}
            className="rounded-lg border border-line bg-raised px-3 py-2 text-[12px] text-ink/85 transition hover:border-accent/50 hover:bg-[#1e2a40]"
          >
            Pehle 2D Floor Map dikhao
          </button>
          <button
            type="button"
            onClick={onEdit}
            className="col-span-2 rounded-lg border border-line bg-raised px-3 py-2 text-[12px] text-ink/85 transition hover:border-accent/50 hover:bg-[#1e2a40]"
          >
            Requirements badlein
          </button>
        </div>
      )}
    </div>
  );
}

function OverviewItem({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-white/8 bg-[#0f172a] p-1.5">
      <span className="grid h-5 w-5 flex-shrink-0 place-items-center rounded-md bg-accent/10 text-accent">
        {icon}
      </span>
      <span className="grid min-w-0 gap-0.5">
        <small className="text-[10px] text-muted">{label}</small>
        <strong className="break-words text-[11px] leading-tight text-ink/90">
          {value}
        </strong>
      </span>
    </div>
  );
}
