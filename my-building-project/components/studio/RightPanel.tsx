"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Search,
  Download,
  Camera,
  Zap,
  Droplets,
  Hammer,
  Eye,
  SlidersHorizontal,
  Home,
  Box,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import type {
  OutlinerItem,
  SelectionInfo,
} from "@/lib/studio/types";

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
  busy: boolean;
  open: boolean;
  onToggle: () => void;
};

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

  const filtered = objects.filter(
    (item) =>
      item.visible &&
      (item.name || "").toLowerCase().includes(search.toLowerCase()),
  );
  const hasElectrical = objects.some((item) =>
    item.category.startsWith("Electrical"),
  );
  const hasPlumbing = objects.some((item) => item.category.startsWith("Plumbing"));
  const hasConstruction = objects.some((item) =>
    item.category.startsWith("Structure"),
  );

  if (!open) {
    return (
      <aside className="flex min-h-0 flex-col items-center border-l border-line bg-panel py-4 max-[800px]:hidden">
        <button
          type="button"
          onClick={onToggle}
          aria-label="Open sidebar"
          title="Open sidebar"
          className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-raised text-ink/80 transition hover:border-accent/50 hover:text-ink"
        >
          <PanelRightOpen size={16} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="flex min-h-0 flex-col gap-1 overflow-y-auto border-l border-line bg-panel px-5 py-5 max-[1150px]:px-3 max-[800px]:hidden">
      <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-[1.2px] text-ink/65">
        <span>Scene Items</span>
        <div className="flex items-center gap-1.5">
          <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[9px] text-muted">
            {objects.length}
          </span>
          <button
            type="button"
            onClick={onToggle}
            aria-label="Close sidebar"
            title="Close sidebar"
            className="grid h-6 w-6 place-items-center rounded-md border border-line bg-raised text-muted transition hover:border-accent/50 hover:text-ink"
          >
            <PanelRightClose size={13} />
          </button>
        </div>
      </div>

      <div className="relative my-3">
        <Search
          size={12}
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
        />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search objects…"
          aria-label="Search objects"
          className="w-full rounded-lg border border-line bg-[#0c1322] py-2 pl-8 pr-2.5 text-[10px] text-ink outline-none transition placeholder:text-muted/60 focus:border-accent/60"
        />
      </div>

      <div className="min-h-[80px] max-h-[220px] overflow-y-auto rounded-lg border border-line bg-[#0e1626] p-1">
        {filtered.length === 0 ? (
          <p className="px-2 py-3 text-[10px] leading-relaxed text-muted">
            Your scene objects will appear here.
          </p>
        ) : (
          filtered.map((item) => (
            <button
              key={item.entity}
              type="button"
              title={item.entity}
              onClick={() => onSelectEntity(item.entity)}
              className={`flex w-full items-center gap-2 overflow-hidden truncate rounded-md px-2 py-1.5 text-left text-[10px] transition ${
                selectedInfo?.entity === item.entity
                  ? "bg-accent/15 text-accent"
                  : "text-ink/65 hover:bg-white/5 hover:text-ink"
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

      <div className="my-4 h-px bg-line" />

      <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-[1.2px] text-ink/65">
        <span>Properties</span>
        <span className="text-[8px] uppercase tracking-[0.5px] text-muted">
          Refine
        </span>
      </div>
      <h2 className="mb-1 mt-3 font-display text-[15px] font-semibold tracking-tight text-ink">
        {selectedInfo?.name || "Scene settings"}
      </h2>
      <p className="text-[10px] leading-relaxed text-muted">
        {selectedInfo?.type || "Select an object to inspect its transform."}
      </p>

      <SectionTitle
        title="Transform"
        action={
          <button
            type="button"
            onClick={props.onResetObject}
            disabled={!selectedInfo}
            className="text-[9px] font-medium tracking-normal text-accent transition hover:text-accent-strong disabled:opacity-40"
          >
            Reset
          </button>
        }
      />
      <TransformInputs
        selectedInfo={selectedInfo}
        onTransform={props.onTransform}
      />
      <label className="mt-2.5 flex items-center gap-2 text-[10px] text-ink/70">
        <input
          type="checkbox"
          checked={props.snap}
          onChange={(event) => props.setSnap(event.target.checked)}
        />
        Snap movement to 0.1 m
      </label>
      <p className="mt-1.5 text-[9px] leading-relaxed text-muted">
        XYZ values use viewport coordinates: Y is height. Design JSON uses
        Blender Z-up.
      </p>

      <SectionTitle title="Surface" />
      <label className="flex items-center justify-between text-[10px] text-ink/70">
        Object tint
        <input
          type="color"
          value={selectedInfo?.color || "#aebdd2"}
          disabled={!selectedInfo}
          onChange={(event) => props.onColor(event.target.value)}
        />
      </label>
      <p className="mt-1.5 text-[9px] leading-relaxed text-muted">
        Material tint and transforms are included in project saves, GLB exports
        and final renders.
      </p>

      <Collapsible title="Interior camera" icon={<Home size={12} />}>
        <select
          aria-label="Room camera"
          value={props.roomCamera}
          onChange={(event) => props.setRoomCamera(event.target.value)}
          className="w-full rounded-lg border border-line bg-[#0c1322] px-2.5 py-2 text-[10px] text-ink outline-none"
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
      </Collapsible>

      <Collapsible title="Construction concept" icon={<Hammer size={12} />}>
        <select
          aria-label="Construction stage"
          value={props.construction}
          onChange={(event) =>
            props.setConstruction(
              event.target.value as "finished" | "frame" | "rebar" | "formwork",
            )
          }
          className="w-full rounded-lg border border-line bg-[#0c1322] px-2.5 py-2 text-[10px] text-ink outline-none"
        >
          <option value="finished">Finished architecture</option>
          <option value="frame">Concrete frame</option>
          <option value="rebar">Column rebar cages</option>
          <option value="formwork">Column shuttering</option>
        </select>
        {hasConstruction && (
          <a
            href={`${props.base}/construction-concept.json`}
            download="construction-concept.json"
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-2 text-[10px] text-ink/80 transition hover:border-accent/40 hover:bg-[#1e2a40]"
          >
            <Download size={11} /> Download concept quantities
          </a>
        )}
        <p className="text-[9px] leading-relaxed text-muted">
          Assumed frame sizes and column cages only. Beam/slab reinforcement and
          structural analysis are not included. Not a procurement BOQ.
        </p>
      </Collapsible>

      <Collapsible title="Electrical concept" icon={<Zap size={12} />}>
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
        {hasElectrical && (
          <a
            href={`${props.base}/electrical-concept.json`}
            download="electrical-concept.json"
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-2 text-[10px] text-ink/80 transition hover:border-accent/40 hover:bg-[#1e2a40]"
          >
            <Download size={11} /> Download concept circuit report
          </a>
        )}
        <p className="text-[9px] leading-relaxed text-muted">
          Amber: lighting · Blue: power. Concept topology only; routes may cross
          walls. No cable/breaker sizing, wet-area circuits or engineer approval.
        </p>
      </Collapsible>

      <Collapsible title="Plumbing concept" icon={<Droplets size={12} />}>
        <Check
          checked={props.cold}
          onChange={props.setCold}
          label="Cold water · cyan"
        />
        <Check
          checked={props.hot}
          onChange={props.setHot}
          label="Hot water · red"
        />
        <Check
          checked={props.drain}
          onChange={props.setDrain}
          label="Drainage · brown"
        />
        <WideButton disabled={busy} onClick={props.onShowServices}>
          Show all services clearly
        </WideButton>
        {hasPlumbing && (
          <a
            href={`${props.base}/plumbing-concept.json`}
            download="plumbing-concept.json"
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-2 text-[10px] text-ink/80 transition hover:border-accent/40 hover:bg-[#1e2a40]"
          >
            <Download size={11} /> Download plumbing concept
          </a>
        )}
        <p className="text-[9px] leading-relaxed text-muted">
          Concept connections only; routes may cross walls. Drain slope, pipe
          sizes, venting and external water/sewer connections need engineering
          design.
        </p>
      </Collapsible>

      <Collapsible title="Viewport" icon={<Eye size={12} />} defaultOpen>
        <Check checked={props.grid} onChange={props.setGrid} label="Ground grid & axes" />
        <Check checked={props.edges} onChange={props.setEdges} label="Edge overlay" />
        <Check checked={props.shadows} onChange={props.setShadows} label="Sun shadows" />
        <label className="mt-3 flex justify-between gap-2 text-[10px] text-ink/70">
          <span>Exposure</span>
          <output className="text-[9px] text-accent">
            {props.exposure.toFixed(2)}
          </output>
        </label>
        <input
          type="range"
          min={0.3}
          max={2}
          step={0.05}
          value={props.exposure}
          onChange={(event) => props.setExposure(Number(event.target.value))}
          className="mt-1 w-full"
        />
        <label className="mt-2 flex justify-between gap-2 text-[10px] text-ink/70">
          <span>Sun angle</span>
          <output className="text-[9px] text-accent">{props.sun}°</output>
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
      </Collapsible>

      <Collapsible title="Project output" icon={<SlidersHorizontal size={12} />}>
        <WideButton disabled={busy} onClick={props.onExportGlb}>
          ↓ Export current GLB
        </WideButton>
        <WideButton disabled={busy} onClick={props.onExportBlend}>
          ↓ Build &amp; download .blend
        </WideButton>
        <WideButton disabled={busy} onClick={props.onScreenshot}>
          <Camera size={11} /> Viewport screenshot
        </WideButton>
        <p className="text-[9px] leading-relaxed text-muted">
          Rendered preview is interactive. Render image runs Blender Cycles for
          a separate final image.
        </p>
      </Collapsible>

      <div className="mt-4 flex items-center gap-1.5 border-t border-line pt-3 text-[8px] uppercase tracking-[0.7px] text-muted/70">
        <Box size={10} /> FORM <span className="text-white/20">/</span> Local
        studio workspace
      </div>
    </aside>
  );
}

function SectionTitle({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-2 mt-5 flex items-center justify-between border-t border-line pt-4 text-[9px] font-semibold uppercase tracking-[1.2px] text-ink/65">
      <span>{title}</span>
      {action}
    </div>
  );
}

function Collapsible({
  title,
  icon,
  defaultOpen = false,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mt-4 border-t border-line pt-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-1.5 text-left text-[9px] font-semibold uppercase tracking-[1.2px] text-ink/65 transition hover:text-ink"
      >
        <span className="text-accent">{icon}</span>
        {title}
        <ChevronDown
          size={12}
          className={`ml-auto transition ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <div className="mt-2.5 grid gap-1">{children}</div>}
    </div>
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
    <label className="flex items-center gap-2 py-1 text-[10px] text-ink/70">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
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
      className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-2 text-[10px] text-ink/80 transition hover:border-accent/40 hover:bg-[#1e2a40] disabled:opacity-40"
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
          <span className="w-[52px] flex-shrink-0 text-[9px] text-muted">
            {label}
          </span>
          {["X", "Y", "Z"].map((axis, index) => {
            const key = `${field}-${index}`;
            const axisColor =
              index === 0
                ? "text-red-300"
                : index === 1
                  ? "text-emerald-300"
                  : "text-sky-300";
            return (
              <label key={axis} className="relative min-w-0 flex-1">
                <span
                  className={`pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[8px] ${axisColor}`}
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
                  className="w-full rounded-lg border border-line bg-[#0c1322] py-1.5 pl-5 pr-1 text-[9px] text-ink outline-none transition focus:border-accent/60 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                />
              </label>
            );
          })}
        </div>
      ))}
    </div>
  );
}
