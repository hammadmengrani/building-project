"use client";

import { useEffect, useRef, useState } from "react";
import {
  Search,
  Download,
  Camera,
  Zap,
  Droplets,
  Hammer,
  Eye,
  Home,
  Box,
  PanelRightClose,
  PanelRightOpen,
  Layers,
  SlidersHorizontal,
  Share2,
  FileSpreadsheet,
} from "lucide-react";
import type { OutlinerItem, SelectionInfo } from "@/lib/studio/types";

type TabId = "scene" | "systems" | "style" | "export";

type Props = {
  objects: OutlinerItem[];
  search: string;
  setSearch: (value: string) => void;
  selectedInfo: SelectionInfo | null;
  onSelectEntity: (entity: string) => void;
  onResetObject: () => void;
  onColor: (color: string) => void;
  onTransform: (
    field: "position" | "rotation" | "scale",
    index: number,
    value: number,
  ) => void;
  snap: boolean;
  setSnap: (value: boolean) => void;
  grid: boolean;
  setGrid: (value: boolean) => void;
  edges: boolean;
  setEdges: (value: boolean) => void;
  shadows: boolean;
  setShadows: (value: boolean) => void;
  exposure: number;
  setExposure: (value: number) => void;
  sun: number;
  setSun: (value: number) => void;
  roomOptions: { id: string; name: string }[];
  roomCamera: string;
  setRoomCamera: (value: string) => void;
  ceilings: boolean;
  setCeilings: (value: boolean) => void;
  onRebuildInterior: () => void;
  onEnterRoom: () => void;
  construction: "finished" | "frame" | "rebar" | "formwork";
  setConstruction: (
    value: "finished" | "frame" | "rebar" | "formwork",
  ) => void;
  electrical: boolean;
  setElectrical: (value: boolean) => void;
  isolate: boolean;
  setIsolate: (value: boolean) => void;
  cold: boolean;
  setCold: (value: boolean) => void;
  hot: boolean;
  setHot: (value: boolean) => void;
  drain: boolean;
  setDrain: (value: boolean) => void;
  onShowServices: () => void;
  base: string;
  onExportGlb: () => void;
  onExportBlend: () => void;
  onScreenshot: () => void;
  onOpenBoq: () => void;
  busy: boolean;
  open: boolean;
  onToggle: () => void;
};

const ELECTRICAL_LEGEND = [
  { label: "Lighting & Fan", color: "#f59e0b" },
  { label: "Power", color: "#3b82f6" },
  { label: "AC Isolator", color: "#a855f7" },
  { label: "TV / Data", color: "#06b6d4" },
  { label: "Kitchen", color: "#f97316" },
  { label: "Exhaust", color: "#14b8a6" },
];

export default function RightPanel(props: Props) {
  const {
    objects,
    search,
    setSearch,
    selectedInfo,
    onSelectEntity,
    busy,
    open,
    onToggle,
  } = props;

  const [tab, setTab] = useState<TabId>("scene");

  const filtered = objects.filter(
    (item) =>
      item.visible &&
      (item.name || "").toLowerCase().includes(search.toLowerCase()),
  );
  const hasElectrical = objects.some((item) =>
    item.category.startsWith("Electrical"),
  );
  const hasPlumbing = objects.some((item) =>
    item.category.startsWith("Plumbing"),
  );
  const hasConstruction = objects.some((item) =>
    item.category.startsWith("Structure"),
  );

  if (!open) {
    return (
      <aside className="flex min-h-0 flex-col items-center border-l border-line/90 bg-panel py-4 max-[800px]:hidden">
        <button
          type="button"
          onClick={onToggle}
          aria-label="Open sidebar"
          title="Open sidebar"
          className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-raised text-ink/80 transition hover:border-accent/50 hover:text-ink"
        >
          <PanelRightOpen size={16} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="flex min-h-0 flex-col border-l border-line/90 bg-panel max-[800px]:hidden">
      <div className="flex items-center justify-between border-b border-line/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-[1.2px] text-ink/85">
            Layers & details
          </span>
          <span className="rounded-full border border-line/80 bg-raised px-2 py-0.5 text-[9px] font-semibold text-accent">
            {objects.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-label="Close sidebar"
          title="Close sidebar"
          className="grid h-7 w-7 place-items-center rounded-lg border border-line/80 bg-raised/70 text-muted transition hover:border-accent/50 hover:text-ink"
        >
          <PanelRightClose size={13} />
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1 border-b border-line/80 bg-[#080e1a]/60 p-1.5">
        {(
          [
            ["scene", "Scene", Layers],
            ["systems", "MEP", Zap],
            ["style", "View", SlidersHorizontal],
            ["export", "Export", Share2],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex flex-col items-center gap-1 rounded-lg py-1.5 text-[9px] font-semibold transition ${
              tab === id
                ? "bg-accent/15 text-accent shadow-sm"
                : "text-muted hover:bg-white/5 hover:text-ink"
            }`}
          >
            <Icon size={12} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {tab === "scene" && (
          <div className="grid gap-3.5">
            <div className="relative">
              <Search
                size={12}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search scene items…"
                aria-label="Search objects"
                className="w-full rounded-xl border border-line bg-[#070d18] py-2 pl-8 pr-2.5 text-[10.5px] text-ink outline-none transition placeholder:text-muted/60 focus:border-accent/60"
              />
            </div>

            <div className="min-h-[88px] max-h-[210px] overflow-y-auto rounded-xl border border-line/90 bg-[#080f1d] p-1">
              {filtered.length === 0 ? (
                <p className="px-2.5 py-4 text-center text-[10px] leading-relaxed text-muted">
                  Your scene objects will appear here.
                </p>
              ) : (
                filtered.map((item) => (
                  <button
                    key={item.entity}
                    type="button"
                    title={item.entity}
                    onClick={() => onSelectEntity(item.entity)}
                    className={`flex w-full items-center gap-2 overflow-hidden truncate rounded-lg px-2.5 py-1.5 text-left text-[10px] transition ${
                      selectedInfo?.entity === item.entity
                        ? "bg-accent/16 font-medium text-accent"
                        : "text-ink/70 hover:bg-white/5 hover:text-ink"
                    }`}
                  >
                    <span className="flex-shrink-0 text-[9px] text-muted/80">
                      {item.category === "Furniture" ? "◈" : "◇"}
                    </span>
                    <span className="truncate">{item.name}</span>
                  </button>
                ))
              )}
            </div>

            <Card
              title="Selection"
              action={
                <button
                  type="button"
                  onClick={props.onResetObject}
                  disabled={!selectedInfo}
                  className="text-[9.5px] font-medium text-accent transition hover:text-accent-strong disabled:opacity-40"
                >
                  Reset
                </button>
              }
            >
              <div className="mb-2.5">
                <h2 className="font-display text-[14px] font-semibold tracking-tight text-ink">
                  {selectedInfo?.name || "No object selected"}
                </h2>
                <p className="text-[10px] text-muted">
                  {selectedInfo?.type ||
                    "Click any element in the 3D view or list above."}
                </p>
              </div>
              <TransformInputs
                selectedInfo={selectedInfo}
                onTransform={props.onTransform}
              />
              <div className="mt-3 flex items-center justify-between border-t border-line/70 pt-2.5">
                <label className="flex items-center gap-2 text-[10px] text-ink/75">
                  <input
                    type="checkbox"
                    checked={props.snap}
                    onChange={(event) => props.setSnap(event.target.checked)}
                  />
                  Snap 0.1 m
                </label>
                <label className="flex items-center gap-2 text-[10px] text-ink/75">
                  Tint
                  <input
                    type="color"
                    value={selectedInfo?.color || "#aebdd2"}
                    disabled={!selectedInfo}
                    onChange={(event) => props.onColor(event.target.value)}
                  />
                </label>
              </div>
            </Card>
          </div>
        )}

        {tab === "systems" && (
          <div className="grid gap-3">
            <Card
              title="Electrical Concept"
              icon={<Zap size={12} className="text-amber-400" />}
            >
              <Check
                checked={props.electrical}
                onChange={props.setElectrical}
                label="Show electrical routes"
              />
              <Check
                checked={props.isolate}
                onChange={props.setIsolate}
                label="Isolate selected services"
              />
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {ELECTRICAL_LEGEND.map((item) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line/80 bg-[#080f1d] px-2 py-0.5 text-[8.5px] font-medium text-ink/75"
                  >
                    <i
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: item.color }}
                    />
                    {item.label}
                  </span>
                ))}
              </div>
              {hasElectrical && (
                <DownloadLink
                  href={`${props.base}/electrical-concept.json`}
                  filename="electrical-concept.json"
                  label="Download circuit report"
                />
              )}
              <p className="mt-2 text-[9px] leading-relaxed text-muted">
                Concept topology only — not engineer reviewed.
              </p>
            </Card>

            <Card
              title="Plumbing & Water"
              icon={<Droplets size={12} className="text-sky-400" />}
            >
              <Check
                checked={props.cold}
                onChange={props.setCold}
                label="Cold water · cyan (UGWT / pump / OHT)"
              />
              <Check
                checked={props.hot}
                onChange={props.setHot}
                label="Hot water · red (geyser)"
              />
              <Check
                checked={props.drain}
                onChange={props.setDrain}
                label="Drainage · brown (floor drains)"
              />
              <WideButton disabled={busy} onClick={props.onShowServices}>
                Show all services clearly
              </WideButton>
              {hasPlumbing && (
                <DownloadLink
                  href={`${props.base}/plumbing-concept.json`}
                  filename="plumbing-concept.json"
                  label="Download plumbing report"
                />
              )}
            </Card>

            <Card
              title="Structure & Stage"
              icon={<Hammer size={12} className="text-indigo-400" />}
            >
              <select
                aria-label="Construction stage"
                value={props.construction}
                onChange={(event) =>
                  props.setConstruction(
                    event.target.value as
                      | "finished"
                      | "frame"
                      | "rebar"
                      | "formwork",
                  )
                }
                className="w-full rounded-xl border border-line bg-[#070d18] px-2.5 py-2 text-[10px] text-ink outline-none focus:border-accent/60"
              >
                <option value="finished">Finished architecture</option>
                <option value="frame">Concrete frame</option>
                <option value="rebar">Column rebar cages</option>
                <option value="formwork">Column shuttering</option>
              </select>
              {hasConstruction && (
                <DownloadLink
                  href={`${props.base}/construction-concept.json`}
                  filename="construction-concept.json"
                  label="Download concept quantities"
                />
              )}
            </Card>
          </div>
        )}

        {tab === "style" && (
          <div className="grid gap-3">
            <Card
              title="Interior Camera"
              icon={<Home size={12} className="text-accent" />}
            >
              <select
                aria-label="Room camera"
                value={props.roomCamera}
                onChange={(event) => props.setRoomCamera(event.target.value)}
                className="w-full rounded-xl border border-line bg-[#070d18] px-2.5 py-2 text-[10px] text-ink outline-none focus:border-accent/60"
              >
                {props.roomOptions.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
              <Check
                checked={props.ceilings}
                onChange={props.setCeilings}
                label="Show ceilings in room view"
              />
              <WideButton disabled={busy} onClick={props.onRebuildInterior}>
                Rebuild interior + services
              </WideButton>
              <WideButton disabled={busy} onClick={props.onEnterRoom}>
                Enter selected room
              </WideButton>
            </Card>

            <Card
              title="Viewport & Lighting"
              icon={<Eye size={12} className="text-accent" />}
            >
              <Check
                checked={props.grid}
                onChange={props.setGrid}
                label="Ground grid & axes"
              />
              <Check
                checked={props.edges}
                onChange={props.setEdges}
                label="Edge overlay"
              />
              <Check
                checked={props.shadows}
                onChange={props.setShadows}
                label="Sun shadows"
              />
              <label className="mt-3 flex justify-between gap-2 text-[10px] text-ink/75">
                <span>Exposure</span>
                <output className="font-mono text-[9.5px] text-accent">
                  {props.exposure.toFixed(2)}
                </output>
              </label>
              <input
                type="range"
                min={0.3}
                max={2}
                step={0.05}
                value={props.exposure}
                onChange={(event) =>
                  props.setExposure(Number(event.target.value))
                }
                className="mt-1 w-full"
              />
              <label className="mt-3 flex justify-between gap-2 text-[10px] text-ink/75">
                <span>Sun angle</span>
                <output className="font-mono text-[9.5px] text-accent">
                  {props.sun}°
                </output>
              </label>
              <input
                type="range"
                min={0}
                max={180}
                step={1}
                value={props.sun}
                onChange={(event) => props.setSun(Number(event.target.value))}
                className="mt-1 w-full"
              />
            </Card>
          </div>
        )}

        {tab === "export" && (
          <div className="grid gap-3">
            <Card
              title="BOQ / BOM"
              icon={<FileSpreadsheet size={12} className="text-accent" />}
            >
              <WideButton disabled={busy} onClick={props.onOpenBoq}>
                <FileSpreadsheet size={12} /> BOQ / BOM Check
              </WideButton>
              <p className="mt-2.5 text-[9.5px] leading-relaxed text-muted">
                Current scene se concept quantities, line items aur CSV
                download karein. Certified engineering estimate nahi hai.
              </p>
            </Card>
            <Card
              title="Project Output"
              icon={<Download size={12} className="text-accent" />}
            >
              <WideButton disabled={busy} onClick={props.onExportGlb}>
                <Download size={12} /> Export current GLB
              </WideButton>
              <WideButton disabled={busy} onClick={props.onExportBlend}>
                <Download size={12} /> Build &amp; download .blend
              </WideButton>
              <WideButton disabled={busy} onClick={props.onScreenshot}>
                <Camera size={12} /> Viewport screenshot
              </WideButton>
              <p className="mt-2.5 text-[9.5px] leading-relaxed text-muted">
                Interactive preview runs in Three.js. Use{" "}
                <strong className="text-ink/80">Render image</strong> in the
                header for final Blender Cycles output.
              </p>
            </Card>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 border-t border-line/80 bg-[#080e1a]/70 px-4 py-2.5 text-[8.5px] uppercase tracking-[0.9px] text-muted/70">
        <Box size={10} /> APNA GHAR <span className="text-muted/50">/</span> Local
        studio workspace
      </div>
    </aside>
  );
}

function Card({
  title,
  icon,
  action,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line/85 bg-[#0e1729]/85 p-3.5 shadow-sm">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[1.2px] text-ink/75">
          {icon}
          {title}
        </span>
        {action}
      </div>
      {children}
    </section>
  );
}

function DownloadLink({
  href,
  filename,
  label,
}: {
  href: string;
  filename: string;
  label: string;
}) {
  return (
    <a
      href={href}
      download={filename}
      className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-line/90 bg-raised/70 px-3 py-2 text-[10px] font-medium text-ink/85 transition hover:border-accent/45 hover:bg-[#1a2740]"
    >
      <Download size={11} /> {label}
    </a>
  );
}

function Check({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex items-center gap-2 py-1 text-[10px] text-ink/75">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function WideButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-line/90 bg-raised/90 px-3 py-2 text-[10px] font-medium text-ink/85 transition hover:border-accent/45 hover:bg-[#1a2740] disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function TransformInputs({
  selectedInfo,
  onTransform,
}: {
  selectedInfo: SelectionInfo | null;
  onTransform: (
    field: "position" | "rotation" | "scale",
    index: number,
    value: number,
  ) => void;
}) {
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    for (const field of ["position", "rotation", "scale"] as const) {
      for (let index = 0; index < 3; index++) {
        const key = `${field}-${index}`;
        const input = inputs.current[key];
        if (!input) continue;
        input.disabled = !selectedInfo;
        const value = selectedInfo ? selectedInfo[field][index] : 0;
        input.value = value.toFixed(2);
      }
    }
  }, [selectedInfo]);

  const commit = (
    field: "position" | "rotation" | "scale",
    index: number,
  ) => {
    const input = inputs.current[`${field}-${index}`];
    if (!input || !selectedInfo) return;
    onTransform(field, index, Number(input.value));
  };

  return (
    <div className="grid gap-2">
      {(
        [
          ["position", "Location"],
          ["rotation", "Rotation"],
          ["scale", "Scale"],
        ] as const
      ).map(([field, label]) => (
        <div key={field} className="flex items-center gap-1.5">
          <span className="w-[50px] flex-shrink-0 text-[9px] font-medium text-muted">
            {label}
          </span>
          {["X", "Y", "Z"].map((axis, index) => {
            const key = `${field}-${index}`;
            const axisColor =
              index === 0
                ? "text-rose-400"
                : index === 1
                  ? "text-emerald-400"
                  : "text-sky-400";
            return (
              <label key={axis} className="relative min-w-0 flex-1">
                <span
                  className={`pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[8px] font-bold ${axisColor}`}
                >
                  {axis}
                </span>
                <input
                  ref={(node) => {
                    inputs.current[key] = node;
                  }}
                  type="number"
                  step={field === "rotation" ? 5 : 0.1}
                  aria-label={`${field} ${axis}`}
                  disabled={!selectedInfo}
                  onChange={() => commit(field, index)}
                  onBlur={() => commit(field, index)}
                  onInput={(event) => {
                    clearTimeout(timers.current[key]);
                    const value = (event.target as HTMLInputElement).value;
                    timers.current[key] = setTimeout(() => {
                      if (!selectedInfo) return;
                      onTransform(field, index, Number(value));
                    }, 250);
                  }}
                  className="w-full rounded-lg border border-line bg-[#070d18] py-1.5 pl-4.5 pr-1 font-mono text-[9px] text-ink outline-none transition focus:border-accent/60 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                />
              </label>
            );
          })}
        </div>
      ))}
    </div>
  );
}
