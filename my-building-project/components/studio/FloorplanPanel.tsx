"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, RotateCw, MousePointer2 } from "lucide-react";
import type { Scene } from "@/lib/studio/types";

const SCALE = 44;
const PADDING = 0.65;

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

type Props = {
  scene: Scene;
  has3d: boolean;
  canReset: boolean;
  busy: boolean;
  statusText: string;
  statusValid: boolean;
  onSceneChange: (scene: Scene) => void;
  onDirty: () => void;
  onValidate: (scene: Scene) => void | Promise<unknown>;
  onBuild: () => void;
  onReset: () => void;
  onRepair?: () => void;
  onAutoFurnish?: () => void;
};

function floorPlanColor(color: any) {
  if (!color) return "#a9bfdc";
  return (
    "#" +
    ["r", "g", "b"]
      .map((key) =>
        Math.round(Math.max(0, Math.min(1, color[key])) * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export default function FloorplanPanel({
  scene,
  has3d,
  canReset,
  busy,
  statusText,
  statusValid,
  onSceneChange,
  onDirty,
  onValidate,
  onBuild,
  onReset,
  onRepair,
  onAutoFurnish,
}: Props) {
  const floors = useMemo(() => scene.upper_floors || [], [scene.upper_floors]);
  const [level, setLevel] = useState("0");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const sceneRef = useRef(scene);
  useEffect(() => {
    sceneRef.current = scene;
  }, [scene]);
  const dragRef = useRef<{
    pointerId: number;
    itemId: string;
    x: number;
    y: number;
    startX: number;
    startY: number;
  } | null>(null);

  const layout =
    level === "0"
      ? scene
      : floors.find((floor) => floor.level === Number(level)) || scene;
  const numericLevel = level === "0" ? 0 : Number(level);

  const rooms = (layout.rooms || []) as Record<string, any>[];
  const openings = (layout.openings || []) as Record<string, any>[];
  const furniture = (layout.furniture || []) as Record<string, any>[];
  const selected = furniture.find((item) => item.id === selectedId);
  const selectedRoom = rooms.find((room) => String(room.id) === selectedRoomId);

  const width = (scene.width + PADDING * 2) * SCALE;
  const height = (scene.depth + PADDING * 2) * SCALE;
  const left = (x: number) => (x + PADDING) * SCALE;
  const top = (y: number) => (scene.depth - y + PADDING) * SCALE;

  const updateScene = (next: Scene) => {
    sceneRef.current = next;
    onSceneChange(next);
  };

  const updateFurniture = (
    itemId: string,
    updater: (item: Record<string, any>) => void,
  ) => {
    const next = clone(sceneRef.current);
    const targetLayout =
      level === "0"
        ? next
        : (next.upper_floors || []).find(
            (floor) => floor.level === Number(level),
          ) || next;
    const list = (targetLayout.furniture || []) as Record<string, any>[];
    const item = list.find((candidate) => candidate.id === itemId);
    if (!item) return null;
    updater(item);
    return next;
  };

  const rotateSelected = (delta: number) => {
    if (!selectedId) return;
    const next = updateFurniture(selectedId, (item) => {
      item.rotation_deg = (((item.rotation_deg + delta) % 360) + 360) % 360;
    });
    if (!next) return;
    updateScene(next);
    onDirty();
    void onValidate(next);
  };

  const updateTitle = (value: string, validate = false) => {
    const next = clone(sceneRef.current);
    const trimmed = value.slice(0, 120);
    next.title = trimmed || undefined;
    updateScene(next);
    onDirty();
    if (validate) void onValidate(next);
  };

  const updateRoomName = (roomId: string, value: string, validate = false) => {
    const next = clone(sceneRef.current);
    const targetLayout =
      level === "0"
        ? next
        : (next.upper_floors || []).find(
            (floor) => floor.level === Number(level),
          ) || next;
    const list = (targetLayout.rooms || []) as Record<string, any>[];
    const room = list.find((candidate) => String(candidate.id) === roomId);
    if (!room) return;
    room.name = value.slice(0, 60);
    updateScene(next);
    onDirty();
    if (validate) void onValidate(next);
  };

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    const furnitureTarget = (event.target as Element).closest("[data-furniture-id]");
    if (furnitureTarget && svgRef.current) {
      const itemId = furnitureTarget.getAttribute("data-furniture-id");
      if (!itemId) return;
      const item = furniture.find((candidate) => candidate.id === itemId);
      if (!item) return;
      event.preventDefault();
      setSelectedId(itemId);
      setSelectedRoomId(null);
      const point = svgRef.current.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const ctm = svgRef.current.getScreenCTM();
      if (!ctm) return;
      const start = point.matrixTransform(ctm.inverse());
      dragRef.current = {
        pointerId: event.pointerId,
        itemId,
        x: item.x,
        y: item.y,
        startX: start.x,
        startY: start.y,
      };
      svgRef.current.setPointerCapture(event.pointerId);
      return;
    }
    const roomTarget = (event.target as Element).closest("[data-room-id]");
    if (roomTarget) {
      const roomId = roomTarget.getAttribute("data-room-id");
      if (roomId) {
        setSelectedRoomId(roomId);
        setSelectedId(null);
      }
      return;
    }
    setSelectedId(null);
    setSelectedRoomId(null);
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !svgRef.current) return;
    const ctm = svgRef.current.getScreenCTM();
    if (!ctm) return;
    const point = svgRef.current.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const current = point.matrixTransform(ctm.inverse());
    const next = updateFurniture(drag.itemId, (item) => {
      item.x =
        Math.round((drag.x + (current.x - drag.startX) / SCALE) * 10) / 10;
      item.y =
        Math.round((drag.y - (current.y - drag.startY) / SCALE) * 10) / 10;
    });
    if (!next) return;
    updateScene(next);
    onDirty();
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    void onValidate(sceneRef.current);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#0c1322]">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-2.5 max-[900px]:items-start max-[900px]:flex-col">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Floor plan floor"
            value={level}
            onChange={(event) => {
              setLevel(event.target.value);
              setSelectedId(null);
              setSelectedRoomId(null);
              void onValidate(sceneRef.current);
            }}
            className="rounded-lg border border-line bg-raised px-2 py-1.5 text-[10px] text-ink outline-none"
          >
            <option value="0">Ground floor</option>
            {floors.map((floor) => (
              <option key={floor.level} value={String(floor.level)}>
                {floor.name || `Floor ${floor.level + 1}`}
              </option>
            ))}
          </select>
          <input
            type="text"
            aria-label="Floor map title"
            placeholder="Floor map title"
            value={scene.title ?? ""}
            maxLength={120}
            onChange={(event) => updateTitle(event.target.value)}
            onBlur={(event) => updateTitle(event.target.value, true)}
            className="w-[140px] rounded-lg border border-line bg-raised px-2 py-1.5 text-[10px] text-ink placeholder:text-ink/40 outline-none focus:border-accent/50"
          />
          {selectedRoom ? (
            <input
              type="text"
              aria-label={`Edit name for ${String(selectedRoom.id)}`}
              placeholder="Room label"
              value={String(selectedRoom.name ?? "")}
              maxLength={60}
              onChange={(event) =>
                updateRoomName(String(selectedRoom.id), event.target.value)
              }
              onBlur={(event) =>
                updateRoomName(String(selectedRoom.id), event.target.value, true)
              }
              className="w-[130px] rounded-lg border border-accent/40 bg-raised px-2 py-1.5 text-[10px] text-ink placeholder:text-ink/40 outline-none focus:border-accent"
            />
          ) : (
            <span className="text-[10px] text-ink/70">
              {selected
                ? `${String(selected.kind).toUpperCase()} · ${Number(
                    selected.x,
                  ).toFixed(1)}, ${Number(selected.y).toFixed(1)} m · ${Math.round(
                    Number(selected.rotation_deg),
                  )}°`
                : "Room par click karke naam edit karein"}
            </span>
          )}
          <button
            type="button"
            id="fp-rot-left"
            disabled={!selected}
            onClick={() => rotateSelected(-90)}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised px-2 py-1.5 text-[10px] text-ink/80 transition hover:border-accent/40 disabled:opacity-40"
            title="Rotate -90°"
          >
            <RotateCcw size={11} /> -90°
          </button>
          <button
            type="button"
            id="fp-rot-right"
            disabled={!selected}
            onClick={() => rotateSelected(90)}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised px-2 py-1.5 text-[10px] text-ink/80 transition hover:border-accent/40 disabled:opacity-40"
            title="Rotate +90°"
          >
            <RotateCw size={11} /> +90°
          </button>
          <button
            type="button"
            disabled={!canReset}
            onClick={() => {
              setSelectedId(null);
              onReset();
            }}
            className="rounded-lg border border-line bg-raised px-2 py-1.5 text-[10px] text-ink/80 transition hover:border-accent/40 disabled:opacity-40"
            title="Reset floor map edits"
          >
            Reset
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`max-w-[240px] truncate rounded-md px-2 py-1 text-[10px] ${
              statusValid
                ? "bg-emerald-500/10 text-emerald-200/80"
                : "bg-red-500/10 text-red-200/80"
            }`}
          >
            {statusText || "Ready"}
          </span>
          {onAutoFurnish && (
            <button
              type="button"
              disabled={busy}
              onClick={onAutoFurnish}
              className="rounded-lg border border-sky-400/35 bg-sky-500/12 px-2.5 py-1.5 text-[10px] font-semibold text-sky-200 transition hover:bg-sky-500/22 disabled:opacity-40"
              title="Rooms mein sofa, TV, bed, kitchen aur bathroom fixtures add karein"
            >
              🪑 Auto-Furnish
            </button>
          )}
          {!statusValid && onRepair && (
            <button
              type="button"
              disabled={busy}
              onClick={onRepair}
              className={`rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1.5 text-[10px] font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40 ${
                busy ? "busy-pulse" : ""
              }`}
              title="Rooms ki jagah badle baghair doors aur reachability fix karein"
            >
              🔧 Fix Doors
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onBuild}
            className={`rounded-lg bg-accent px-3.5 py-2 text-[11px] font-bold text-accent-ink transition hover:bg-accent-strong ${
              busy ? "busy-pulse" : ""
            }`}
          >
            ◈ {has3d ? "3D Update Karein" : "3D Visualization Banao"}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[radial-gradient(circle_at_center,#17243b_0%,#080d18_100%)] p-3">
        <svg
          ref={svgRef}
          aria-label="Interactive 2D floor map"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="xMidYMid meet"
          className="h-full min-h-[280px] w-full min-w-[320px] touch-none select-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
        >
          <rect
            x={left(0)}
            y={top(scene.depth)}
            width={scene.width * SCALE}
            height={scene.depth * SCALE}
            className="floorplan-outline"
          />
          {rooms.map((room, index) => {
            const roomId = String(room.id ?? index);
            const x = left(Number(room.x));
            const y = top(Number(room.y) + Number(room.depth));
            const w = Number(room.width) * SCALE;
            const h = Number(room.depth) * SCALE;
            const isSelected = selectedRoomId === roomId;
            return (
              <g
                key={roomId}
                data-room-id={roomId}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-label={`Select room ${String(room.name || room.kind || roomId)}`}
              >
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={room.floor_color ? floorPlanColor(room.floor_color) : "#9fb6d4"}
                  className="floorplan-room"
                  stroke={isSelected ? "#38bdf8" : undefined}
                  strokeWidth={isSelected ? 3 : undefined}
                />
                {(() => {
                  const rawLabel = String(room.name || "").trim();
                  const showLabel =
                    rawLabel.length > 0 &&
                    rawLabel.toLowerCase() !== "unlabeled room";
                  return showLabel ? (
                    <>
                      <text x={x + w / 2} y={y + h / 2} className="floorplan-room-label">
                        {rawLabel}
                      </text>
                      <text x={x + w / 2} y={y + h / 2 + 14} className="floorplan-room-area">
                        {(Number(room.width) * Number(room.depth)).toFixed(1)} m²
                      </text>
                    </>
                  ) : (
                    <text x={x + w / 2} y={y + h / 2 + 4} className="floorplan-room-area">
                      {(Number(room.width) * Number(room.depth)).toFixed(1)} m²
                    </text>
                  );
                })()}
              </g>
            );
          })}
          {openings.map((opening, index) => {
            const x = left(Number(opening.x));
            const y = top(Number(opening.y));
            const half = (Number(opening.width) * SCALE) / 2;
            const attrs =
              opening.axis === "x"
                ? {
                    x1: x - half,
                    y1: y,
                    x2: x + half,
                    y2: y,
                  }
                : {
                    x1: x,
                    y1: y - half,
                    x2: x,
                    y2: y + half,
                  };
            return (
              <line
                key={String(opening.id ?? index)}
                {...attrs}
                className={`floorplan-opening ${opening.kind}`}
              />
            );
          })}
          {furniture.map((item) => {
            const centerX = left(Number(item.x) + Number(item.width) / 2);
            const centerY = top(Number(item.y) + Number(item.depth) / 2);
            return (
              <g
                key={String(item.id)}
                transform={`translate(${centerX} ${centerY}) rotate(${-Number(
                  item.rotation_deg,
                )})`}
                className={`floorplan-furniture ${
                  item.id === selectedId ? "selected" : ""
                }`}
                data-furniture-id={item.id}
                role="button"
                tabIndex={0}
                aria-label={`Move ${item.kind}`}
              >
                <rect
                  x={(-Number(item.width) * SCALE) / 2}
                  y={(-Number(item.depth) * SCALE) / 2}
                  width={Number(item.width) * SCALE}
                  height={Number(item.depth) * SCALE}
                  rx={3}
                />
                <text x={0} y={3}>
                  {String(item.kind).replaceAll("_", " ")}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex justify-between gap-2.5 border-t border-line px-4 py-2 text-[10px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <MousePointer2 size={11} /> Furniture drag karein (0.1 m snap) · Click
          karke select aur rotate karein
        </span>
        <span>
          {numericLevel === 0 ? "Ground floor" : `Floor ${numericLevel + 1}`} ·{" "}
          {scene.width} × {scene.depth} m
        </span>
      </div>
    </div>
  );
}
