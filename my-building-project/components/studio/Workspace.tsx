"use client";

import {
  ArrowUpLeft,
  Move,
  RotateCw,
  Scaling,
  Undo2,
  Redo2,
  Grid3x3,
  Box,
  Home,
} from "lucide-react";
import type {
  Scene,
  SelectionInfo,
  ShadingMode,
  ToolMode,
  ViewMode,
  WorkspaceMode,
} from "@/lib/studio/types";
import FloorplanPanel from "./FloorplanPanel";

type Props = {
  viewportRef: React.RefObject<HTMLDivElement | null>;
  workspaceMode: WorkspaceMode;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  scene: Scene | null;
  has3d: boolean;
  modelLoaded: boolean;
  view: ViewMode;
  setView: (view: ViewMode) => void;
  floor: string;
  setFloor: (floor: string) => void;
  viewModeLabel: string;
  onNormalView: () => void;
  onFrame: () => void;
  shading: ShadingMode;
  setShading: (mode: ShadingMode) => void;
  sceneBadge: string;
  tool: ToolMode;
  setTool: (tool: ToolMode) => void;
  onUndo: () => void;
  onRedo: () => void;
  onCamera: (preset: "top" | "front" | "right" | "perspective") => void;
  selectedInfo: SelectionInfo | null;
  status: string;
  stats: string;
  notice: { text: string; error: boolean } | null;
  busy: boolean;
  floorplan: {
    sceneKey: number;
    canReset: boolean;
    statusText: string;
    statusValid: boolean;
    onSceneChange: (scene: Scene) => void;
    onDirty: () => void;
    onValidate: (scene: Scene) => void | Promise<unknown>;
    onBuild: () => void;
    onReset: () => void;
  };
};

export default function Workspace({
  viewportRef,
  workspaceMode,
  setWorkspaceMode,
  scene,
  has3d,
  modelLoaded,
  view,
  setView,
  floor,
  setFloor,
  viewModeLabel,
  onNormalView,
  onFrame,
  shading,
  setShading,
  sceneBadge,
  tool,
  setTool,
  onUndo,
  onRedo,
  onCamera,
  selectedInfo,
  status,
  stats,
  notice,
  busy,
  floorplan,
}: Props) {
  const storeys = scene?.storeys || 1;
  const isFloorPlan = workspaceMode === "floorplan";
  const showFloorplan = isFloorPlan && Boolean(scene);

  return (
    <section className="relative flex min-w-0 flex-col bg-canvas">
      <div className="flex h-[52px] flex-shrink-0 items-center justify-between gap-2.5 border-b border-line bg-[#141c2c] px-4 max-[800px]:px-2">
        <div className="flex items-center gap-2">
          {scene && (
            <div className="flex flex-shrink-0 gap-0.5 rounded-lg border border-line bg-[#0e1525] p-0.5">
              <button
                type="button"
                onClick={() => setWorkspaceMode("3d")}
                disabled={!has3d}
                className={`rounded-md px-2.5 py-1.5 text-[10px] transition ${
                  workspaceMode === "3d"
                    ? "bg-accent/15 text-accent"
                    : "text-ink/60 hover:text-ink"
                }`}
              >
                3D View
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceMode("floorplan")}
                className={`rounded-md px-2.5 py-1.5 text-[10px] transition ${
                  workspaceMode === "floorplan"
                    ? "bg-accent/15 text-accent"
                    : "text-ink/60 hover:text-ink"
                }`}
              >
                2D Floor Map
              </button>
            </div>
          )}
          {!isFloorPlan && (
            <div className="flex gap-0.5 rounded-lg bg-[#0e1525]/60 p-0.5">
              {(
                [
                  ["exterior", "Exterior"],
                  ["interior", "Roof off"],
                  ["cutaway", "Cutaway"],
                ] as [ViewMode, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  disabled={!scene || busy}
                  onClick={() => setView(value)}
                  className={`rounded-md px-2.5 py-1.5 text-[11px] transition ${
                    view === value
                      ? "bg-white/10 text-ink"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        {!isFloorPlan && (
          <div className="flex items-center gap-2">
            <select
              aria-label="Floor selection"
              value={floor}
              onChange={(event) => setFloor(event.target.value)}
              className="max-w-[140px] rounded-lg border border-line bg-raised px-2 py-1.5 text-[10px] text-ink outline-none max-[800px]:max-w-[100px]"
            >
              <option value="all">All floors</option>
              {Array.from({ length: storeys }, (_, index) => (
                <option key={index} value={String(index)}>
                  {index === 0 ? "Ground floor" : `Floor ${index + 1}`}
                </option>
              ))}
            </select>
            <span className="text-[8px] uppercase tracking-[1.2px] text-muted max-[1150px]:hidden">
              {viewModeLabel}
            </span>
            <button
              type="button"
              disabled={!scene || busy}
              onClick={onNormalView}
              className="rounded-lg border border-line bg-raised px-2.5 py-1.5 text-[10px] text-ink/80 transition hover:border-accent/40"
            >
              Back to building
            </button>
            <button
              type="button"
              onClick={onFrame}
              title="Frame scene (F)"
              className="rounded-lg border border-line bg-raised px-2.5 py-1.5 text-[10px] text-ink/80 transition hover:border-accent/40"
            >
              ⌖ Frame
            </button>
          </div>
        )}
      </div>

      {showFloorplan && scene && (
        <FloorplanPanel
          key={floorplan.sceneKey}
          scene={scene}
          has3d={has3d}
          canReset={floorplan.canReset}
          busy={busy}
          statusText={floorplan.statusText}
          statusValid={floorplan.statusValid}
          onSceneChange={floorplan.onSceneChange}
          onDirty={floorplan.onDirty}
          onValidate={floorplan.onValidate}
          onBuild={floorplan.onBuild}
          onReset={floorplan.onReset}
        />
      )}
      <div
        ref={viewportRef}
        className={`relative min-h-[350px] flex-1 overflow-hidden bg-[radial-gradient(ellipse_at_50%_40%,#1b2c45,#0b1220)] max-[520px]:min-h-[440px] ${showFloorplan ? "hidden" : ""}`}
      >
          <div className="pointer-events-none absolute inset-x-4 top-4 z-[2] flex items-center justify-between">
            <div className="pointer-events-auto flex rounded-lg border border-white/10 bg-[#101827]/90 p-1 shadow-lg backdrop-blur">
              {(
                [
                  ["wireframe", "◇", "Wireframe"],
                  ["solid", "●", "Solid"],
                  ["material", "◐", "Material"],
                  ["rendered", "◉", "Rendered"],
                ] as [ShadingMode, string, string][]
              ).map(([value, icon, label]) => (
                <button
                  key={value}
                  type="button"
                  title={label}
                  onClick={() => setShading(value)}
                  className={`rounded-md px-2 py-1.5 text-[13px] transition ${
                    shading === value
                      ? "bg-accent/15 text-accent"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {icon}{" "}
                  <span className="ml-1 align-middle text-[9px] max-[1150px]:hidden">
                    {label}
                  </span>
                </button>
              ))}
            </div>
            <span className="rounded-md bg-[#101827]/85 px-2 py-1.5 text-[8px] tracking-[1px] text-ink/60 max-[800px]:hidden">
              {sceneBadge}
            </span>
          </div>

          <div className="absolute left-4 top-[82px] z-[2] flex flex-col gap-1 rounded-xl border border-white/10 bg-[#101827]/90 p-1.5 shadow-lg backdrop-blur">
            {(
              [
                ["select", "↖", "Select (Q)", ArrowUpLeft],
                ["translate", "✥", "Move (G)", Move],
                ["rotate", "⟳", "Rotate (R)", RotateCw],
                ["scale", "⤢", "Scale (S)", Scaling],
              ] as const
            ).map(([value, symbol, title, Icon]) => (
              <button
                key={value}
                type="button"
                title={title}
                onClick={() => setTool(value)}
                className={`grid h-9 w-9 place-items-center rounded-lg text-[17px] transition ${
                  tool === value
                    ? "bg-accent/15 text-accent"
                    : "text-ink/65 hover:bg-white/5 hover:text-ink"
                }`}
              >
                <Icon size={15} className="hidden" />
                {symbol}
              </button>
            ))}
            <div className="mx-1 my-1 h-px bg-white/10" />
            <button
              type="button"
              title="Undo (Ctrl+Z)"
              onClick={onUndo}
              className="grid h-9 w-9 place-items-center rounded-lg text-ink/65 transition hover:bg-white/5 hover:text-ink"
            >
              <Undo2 size={15} />
            </button>
            <button
              type="button"
              title="Redo (Ctrl+Shift+Z)"
              onClick={onRedo}
              className="grid h-9 w-9 place-items-center rounded-lg text-ink/65 transition hover:bg-white/5 hover:text-ink"
            >
              <Redo2 size={15} />
            </button>
          </div>

          <div className="absolute right-4 top-[78px] z-[2] grid h-[92px] w-[76px] place-items-center">
            <button
              type="button"
              title="Top view"
              onClick={() => onCamera("top")}
              className="absolute left-[25px] top-0 grid h-7 w-7 place-items-center rounded-full bg-[#7198bd] text-[10px] font-bold text-white shadow"
            >
              Z
            </button>
            <button
              type="button"
              title="Front view"
              onClick={() => onCamera("front")}
              className="absolute left-0 top-[36px] grid h-7 w-7 place-items-center rounded-full bg-[#6c9777] text-[10px] font-bold text-white shadow"
            >
              Y
            </button>
            <button
              type="button"
              title="Right view"
              onClick={() => onCamera("right")}
              className="absolute right-0 top-[36px] grid h-7 w-7 place-items-center rounded-full bg-[#b5706a] text-[10px] font-bold text-white shadow"
            >
              X
            </button>
            <button
              type="button"
              title="Perspective"
              onClick={() => onCamera("perspective")}
              className="absolute left-[23px] top-[70px] grid h-7 w-7 place-items-center rounded-md bg-[#1c2b42] text-[8px] font-bold text-ink/70 shadow"
            >
              3D
            </button>
          </div>

          {!modelLoaded && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
              <div className="mb-3 grid h-16 w-16 place-items-center rounded-2xl border border-accent/20 bg-accent/[0.06] text-accent">
                <Home size={30} strokeWidth={1.4} />
              </div>
              <h2 className="mb-1.5 font-display text-[22px] font-semibold tracking-tight text-ink/90">
                Design abhi build nahi hui.
              </h2>
              <p className="max-w-[360px] text-[11px] leading-relaxed text-muted">
                Chat mein brief likhein aur AI ki summary confirm karein. Us ke
                baad 3D model yahan dikhega.
              </p>
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-4 bottom-4 z-[2] flex justify-between text-[9px] text-ink/65">
            <span>
              {selectedInfo ? selectedInfo.name : "No object selected"}
            </span>
            <span className="max-[1150px]:hidden">
              Orbit: drag · Pan: right drag · Zoom: scroll
            </span>
          </div>

          {notice && (
            <div
              role="status"
              className={`absolute bottom-11 left-[74px] right-8 z-[5] max-h-[40%] overflow-auto whitespace-pre-wrap rounded-xl border bg-[#131b2b]/95 p-3.5 text-[11px] leading-relaxed shadow-2xl backdrop-blur ${
                notice.error
                  ? "border-red-800/70 text-red-100"
                  : "border-accent/30 text-ink/85"
              }`}
            >
              {notice.text}
            </div>
          )}
      </div>

      <div className="flex h-8 flex-shrink-0 items-center justify-between gap-2.5 border-t border-line bg-[#0d1424] px-4 text-[9px] text-muted">
        <span className="inline-flex items-center gap-2">
          <i className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400/80" />
          {status}
        </span>
        <span className="inline-flex items-center gap-1.5">
          {isFloorPlan ? <Grid3x3 size={10} /> : <Box size={10} />}
          {isFloorPlan ? "FORM / 2D FLOOR MAP" : stats || "FORM / 3D WORKSPACE"}
        </span>
      </div>
    </section>
  );
}
