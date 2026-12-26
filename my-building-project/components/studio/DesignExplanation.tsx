"use client";

import { Check, Home, Layers, Ruler, Palette, Box } from "lucide-react";
import type { Brief, Scene } from "@/lib/studio/types";

const num = (value: unknown) => Number(value || 0);

export default function DesignExplanation({
  scene,
  brief,
}: {
  scene: Scene;
  brief: Brief | null;
}) {
  const floorLayouts = [
    {
      name: "Ground floor",
      rooms: scene.rooms || [],
      furniture: scene.furniture || [],
    },
    ...(scene.upper_floors || []).map((floor) => ({
      name: floor.name || `Floor ${floor.level + 1}`,
      rooms: floor.rooms || [],
      furniture: floor.furniture || [],
    })),
  ];

  const attached = (brief?.rooms || []).filter(
    (room: Record<string, any>) =>
      room.kind === "bathroom" && room.attached_to,
  );
  const roomNames = new Map(
    (brief?.rooms || []).map((room: Record<string, any>) => [
      room.id,
      room.name,
    ]),
  );

  const finishes: string[] = [];
  const paletteScopes: [string, Record<string, any> | undefined][] = [
    ["Whole-building palette", scene.materials],
    ...floorLayouts.flatMap((floor) =>
      (floor.rooms || []).map(
        (room) =>
          [
            String(room.name || "Room"),
            room.materials as Record<string, any> | undefined,
          ] as [string, Record<string, any> | undefined],
      ),
    ),
  ];
  for (const [scope, palette] of paletteScopes) {
    if (!palette) continue;
    for (const [role, material] of Object.entries(palette)) {
      if (material?.finish) finishes.push(`${scope} — ${role}: ${material.finish}`);
    }
  }

  const site = scene.site as Record<string, any> | undefined;
  const architecture = scene.architecture as Record<string, any> | undefined;

  return (
    <section className="grid gap-2.5 rounded-xl border border-[#26354b] bg-gradient-to-br from-[#121c2e] to-[#0d1424] p-3 shadow-[0_10px_28px_rgba(0,0,0,0.25)]">
      <div className="flex items-center gap-2.5 border-b border-white/8 pb-2.5">
        <span className="grid h-7 w-7 place-items-center rounded-lg border border-accent/35 bg-accent/10 text-accent">
          <Home size={14} />
        </span>
        <div className="grid gap-0.5">
          <strong className="font-display text-[13px] font-semibold text-[#eaf2ff]">
            Design walkthrough
          </strong>
          <small className="text-[11px] text-muted">
            Generated scene ka breakdown
          </small>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <Stat
          icon={<Ruler size={12} />}
          label="Footprint"
          value={`${scene.width} × ${scene.depth} m`}
        />
        <Stat icon={<Layers size={12} />} label="Floors" value={`${scene.storeys || 1}`} />
        <Stat
          icon={<Box size={12} />}
          label="Form"
          value={`${scene.shape || "Custom"}${
            scene.shape === "L"
              ? ` · ${scene.courtyard_corner || "rear-right"}`
              : ""
          }`}
        />
      </div>

      {floorLayouts.map((floor) => (
        <section
          key={floor.name}
          className="min-w-0 rounded-lg border border-white/8 bg-[#0f172a] p-2.5"
        >
          <h4 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-ink/90">
            <span className="grid h-5 w-5 place-items-center rounded-md bg-accent/10 text-accent">
              <Layers size={11} />
            </span>
            {floor.name} · {(floor.rooms || []).length} spaces
          </h4>
          <div className="overflow-x-auto">
            <table className="w-full table-fixed border-collapse text-[11px] leading-[1.5]">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wide text-muted/80">
                  <th className="w-[28%] pb-1.5 pt-0 font-medium">Space</th>
                  <th className="w-[32%] pb-1.5 pt-0 font-medium">Size</th>
                  <th className="w-[40%] pb-1.5 pt-0 font-medium">Furnishing</th>
                </tr>
              </thead>
              <tbody>
                {(floor.rooms || []).map((room, index) => {
                  const width = num(room.width);
                  const depth = num(room.depth);
                  const furnishings = (floor.furniture || [])
                    .filter((item) => item.room_id === room.id)
                    .reduce<Record<string, number>>((counts, item) => {
                      const kind = String(item.kind || "item");
                      counts[kind] = (counts[kind] || 0) + 1;
                      return counts;
                    }, {});
                  const furnitureText = Object.entries(furnishings)
                    .map(
                      ([kind, count]) =>
                        `${count > 1 ? `${count}× ` : ""}${kind.replaceAll(
                          "_",
                          " ",
                        )}`,
                    )
                    .join(" · ");
                  return (
                    <tr key={String(room.id ?? index)} className="border-t border-white/6 align-top">
                      <th className="py-1.5 pr-1 text-left font-semibold text-ink/85">
                        {String(room.name || room.kind || "Room")}
                      </th>
                      <td className="py-1.5 pr-1 text-[#93c5fd]">
                        {width} × {depth} m
                        <br />
                        <small className="text-[10px] text-muted">
                          {(width * depth).toFixed(1)} m²
                        </small>
                      </td>
                      <td className="py-1.5 text-muted">
                        {furnitureText || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {attached.length > 0 && (
        <section className="rounded-lg border border-white/8 bg-[#0f172a] p-2.5">
          <h4 className="mb-2 text-[12px] font-semibold text-ink/90">
            Attached bathrooms
          </h4>
          <ul className="grid gap-1.5">
            {attached.map((room: Record<string, any>, index: number) => (
              <li
                key={String(room.id ?? index)}
                className="rounded-md bg-white/[0.04] px-2 py-1.5 text-[11px] text-ink/75"
              >
                {room.name} → {String(roomNames.get(room.attached_to) || room.attached_to)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {site && (
        <section className="rounded-lg border border-white/8 bg-[#0f172a] p-2.5">
          <h4 className="mb-1.5 text-[12px] font-semibold text-ink/90">
            Plot &amp; outdoor
          </h4>
          <p className="text-[11px] leading-relaxed text-ink/70">
            {String(site.width)} × {String(site.depth)} m plot
            {site.pool
              ? ` · Pool ${site.pool.width} × ${site.pool.depth} m`
              : ""}
            {site.park
              ? ` · Landscaped area ${Math.round(
                  num(site.park.width) * num(site.park.depth),
                )} m²`
              : ""}
            {Array.isArray(site.parking) && site.parking.length
              ? ` · ${site.parking.length} parking bays`
              : ""}
            .
          </p>
        </section>
      )}

      {architecture && (
        <section className="rounded-lg border border-white/8 bg-[#0f172a] p-2.5">
          <h4 className="mb-2 text-[12px] font-semibold text-ink/90">
            Architecture
          </h4>
          <dl className="grid grid-cols-[90px_minmax(0,1fr)] gap-x-2 gap-y-1 text-[11px] leading-relaxed">
            <Detail
              label="Entrance"
              value={`${architecture.entrance_style} · porch ${architecture.porch_width} × ${architecture.porch_depth} m`}
            />
            <Detail
              label="Facade & roof"
              value={`${architecture.parapet_profile} parapet · ${architecture.roof_overhang} m overhang${
                architecture.facade_panels ? " · facade panels" : ""
              }`}
            />
            <Detail
              label="Screens & courtyard"
              value={`${
                architecture.screens
                  ? `${architecture.screen_spacing} m screen spacing`
                  : "No screens"
              } · ${architecture.pergola ? "pergola included" : "no pergola"}`}
            />
            <Detail
              label="Windows"
              value={`ratio ${architecture.window_ratio} · height ${architecture.window_height} m · sill ${architecture.window_sill} m`}
            />
          </dl>
        </section>
      )}

      {finishes.length > 0 && (
        <section className="rounded-lg border border-white/8 bg-[#0f172a] p-2.5">
          <h4 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-ink/90">
            <Palette size={12} className="text-accent" /> Material finishes
          </h4>
          <ul className="grid gap-1.5">
            {finishes.map((finish) => (
              <li
                key={finish}
                className="rounded-md bg-white/[0.04] px-2 py-1.5 text-[11px] text-ink/75"
              >
                {finish}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.07] px-2.5 py-2 text-[11px] text-emerald-200/80">
        <Check size={13} className="text-emerald-300" />
        Scene local geometry validation pass karke export hui.
      </div>
    </section>
  );
}

function Stat({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-white/8 bg-[#0f172a] p-2">
      <span className="mb-1 block text-accent">{icon}</span>
      <small className="block text-[10px] uppercase tracking-wide text-muted">
        {label}
      </small>
      <strong className="block break-words text-[11px] font-semibold text-ink/90">
        {value}
      </strong>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="break-words text-ink/80">{value}</dd>
    </>
  );
}
