"""Raster2Seq geometry + local OCR -> semantic FloorPlanAnalysis.

Geometry, doors and windows always come from Raster2Seq. OCR provides room labels
and printed dimensions. One compact text-only Groq call assigns names/types, with
cache, cooldown and deterministic local fallback so a rate limit never blocks the flow.
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
import os
import re
import time
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from floorplan import FloorPlanAnalysis, ROOM_TYPES, STYLES, parse_json_content

CACHE_DIR = Path(__file__).resolve().parent / 'cache' / 'floorplan-groq'
DEFAULT_MODEL = 'openai/gpt-oss-20b'
DEFAULT_MAX_COMPLETION = 1800

LIVING_WORDS = ('living', 'lounge', 'drawing', 'sitting', 'family', 'reception', 'tv')
BEDROOM_WORDS = ('bedroom', 'bed', 'master', 'guest', 'kids', 'child')
BATHROOM_WORDS = ('bathroom', 'bath', 'washroom', 'toilet', 'wc', 'ensuite', 'attached bath')
KITCHEN_WORDS = ('kitchen', 'cook', 'pantry')
DINING_WORDS = ('dining', 'diner')
CORRIDOR_WORDS = ('corridor', 'hall', 'hallway', 'passage', 'lobby', 'foyer')
STORAGE_WORDS = ('store', 'storage', 'storeroom', 'closet', 'wardrobe')
GARAGE_WORDS = ('garage', 'parking', 'carport')
BALCONY_WORDS = ('balcony', 'terrace', 'patio', 'porch')
STAIRS_WORDS = ('stair', 'stairs', 'staircase', 'steps')
OFFICE_WORDS = ('office', 'study')

_DIM_PAIR_RE = re.compile(
    r"(?P<w>\d+(?:\.\d+)?)(?:\s*(?:'|’|′))?"
    r"(?:\s*-\s*(?P<wi>\d+(?:\.\d+)?)\s*(?:\"|″))?"
    r"\s*(?P<wu>ft|feet|foot|m|meter|meters|metre|metres)?"
    r"\s*(?:x|×|\*|by)\s*"
    r"(?P<h>\d+(?:\.\d+)?)(?:\s*(?:'|’|′))?"
    r"(?:\s*-\s*(?P<hi>\d+(?:\.\d+)?)\s*(?:\"|″))?"
    r"\s*(?P<hu>ft|feet|foot|m|meter|meters|metre|metres)?",
    re.IGNORECASE,
)

FLOORPLAN_SEMANTIC_PROMPT = """You label a floor plan from local Raster2Seq geometry plus OCR text.
You do NOT receive an image. OCR may contain spelling mistakes, missing words or noise.

Rules:
1. Use ONLY room ids supplied by the input. Return every input room once, in the same order.
2. Never invent rooms, doors, windows, coordinates, areas or dimensions.
3. Copy a room name from its ocr text when readable; clean obvious OCR casing/spacing.
4. If OCR has no readable label for a room, KEEP the supplied local_name and local_type (do NOT replace a valid local_name with "Unlabeled room"). Only use "Unlabeled room" / "other" when both OCR and local_name are missing.
5. type must be one of: living, bedroom, kitchen, bathroom, dining, corridor, storage, garage, balcony, stairs, office, other.
6. written_size must be {"width": number, "depth": number, "unit": "m" | "ft"} ONLY when
   both numbers and the unit are clearly present in that room's OCR text or the plan text.
   Otherwise use null. Do not guess or convert units. width is horizontal, depth is vertical.
7. total_size_text copies overall printed size text only when clearly present; otherwise null.
8. has_scale_bar is true only if a scale bar is clearly mentioned/present in OCR text.
9. confidence is 0..1 for your label/type decision based only on the supplied OCR evidence.
10. Reply with ONE JSON object only, with keys plan, rooms, warnings. No markdown, no extra keys.

Output contract:
{
  "plan": {"units": "m" | "ft" | "unknown", "total_size_text": string | null, "has_scale_bar": boolean},
  "rooms": [{"id": string, "name": string, "type": string, "written_size": object | null, "confidence": number}],
  "warnings": [string]
}"""

FT_TO_M = 0.3048
MIN_ROOM_M = 1.60
SNAP_GAP_M = 0.32
CORNER_MARGIN_M = 0.12
DOOR_WIDTH_M = 0.90
WINDOW_WIDTH_M = 1.20


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    result = float(value)
    return result if math.isfinite(result) else None


def _clamp(value: float, low: float, high: float) -> float:
    return min(high, max(low, value))


def _map_unit(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    key = value.strip().lower()
    if key in ('m', 'meter', 'meters', 'metre', 'metres'):
        return 'm'
    if key in ('ft', 'feet', 'foot'):
        return 'ft'
    return None


def _detect_unit(text: str) -> str | None:
    if re.search(r"(?:'|’|′|\"|″|\bft\b|\bfeet\b|\bfoot\b|\binch(?:es)?\b)", text, re.I):
        return 'ft'
    if re.search(r'\b(?:m|meter|meters|metre|metres)\b', text, re.I):
        return 'm'
    return None


def _is_plausible_footprint_dims(dims: dict[str, Any] | None) -> bool:
    if not dims:
        return False
    factor = FT_TO_M if dims.get('unit') == 'ft' else 1.0
    width_m = float(dims['width']) * factor
    depth_m = float(dims['depth']) * factor
    return 5.0 <= width_m <= 60.0 and 5.0 <= depth_m <= 60.0


def _is_plausible_footprint_text(text: str | None, default_unit: str | None = None) -> bool:
    if not isinstance(text, str) or not text.strip():
        return False
    dims = _parse_dimensions(text, default_unit)
    return _is_plausible_footprint_dims(dims)


def _valid_written_size(width: float, depth: float, unit: str) -> bool:
    if not (math.isfinite(width) and math.isfinite(depth) and width > 0 and depth > 0):
        return False
    limit = 300.0 if unit == 'ft' else 100.0
    return width <= limit and depth <= limit


def _written_size(width: float, depth: float, unit: str) -> dict[str, Any] | None:
    if not _valid_written_size(width, depth, unit):
        return None
    return {'width': round(width, 3), 'depth': round(depth, 3), 'unit': unit}


def _normalize_ocr_box(box: Any, image: dict[str, Any] | None = None) -> list[float] | None:
    if not isinstance(box, (list, tuple)) or len(box) != 4:
        return None
    values = [_number(value) for value in box]
    if any(value is None for value in values):
        return None
    x0, y0, x1, y1 = values
    if x1 < x0:
        x0, x1 = x1, x0
    if y1 < y0:
        y0, y1 = y1, y0
    if max(x1, y1) > 1.5 and isinstance(image, dict):
        width = _number(image.get('width'))
        height = _number(image.get('height'))
        if width and height and width > 0 and height > 0:
            x0, x1 = x0 / width, x1 / width
            y0, y1 = y0 / height, y1 / height
    x0, x1 = _clamp(x0, 0.0, 1.0), _clamp(x1, 0.0, 1.0)
    y0, y1 = _clamp(y0, 0.0, 1.0), _clamp(y1, 0.0, 1.0)
    if x1 <= x0 or y1 <= y0:
        return None
    return [x0, y0, x1, y1]


def _ocr_lines(ocr: dict[str, Any] | None) -> list[dict[str, Any]]:
    if not isinstance(ocr, dict):
        return []
    image = ocr.get('image') if isinstance(ocr.get('image'), dict) else None
    raw_lines = ocr.get('lines') if isinstance(ocr.get('lines'), list) else []
    if not raw_lines and isinstance(ocr.get('words'), list):
        raw_lines = ocr['words']
    result = []
    for item in raw_lines[:240]:
        if not isinstance(item, dict):
            continue
        text = re.sub(r'\s+', ' ', str(item.get('text') or '')).strip()
        box = _normalize_ocr_box(item.get('box'), image)
        if not text or not box:
            continue
        confidence = _number(item.get('conf'))
        result.append({
            'text': text[:300],
            'box': box,
            'conf': confidence if confidence is not None else 0.0,
        })
    result.sort(key=lambda item: (round(item['box'][1], 3), item['box'][0]))
    return result


def _box_center(box: list[float]) -> tuple[float, float]:
    return (box[0] + box[2]) / 2.0, (box[1] + box[3]) / 2.0


def _point_in_box(point: tuple[float, float], box: list[float]) -> bool:
    px, py = point
    return box[0] <= px <= box[2] and box[1] <= py <= box[3]


def _point_box_distance(point: tuple[float, float], box: list[float]) -> float:
    px, py = point
    x0, y0, x1, y1 = box
    cx = min(max(px, x0), x1)
    cy = min(max(py, y0), y1)
    return math.hypot(px - cx, py - cy)


def _drawing_extent(project: dict[str, Any], canvas_w: float, canvas_h: float) -> tuple[float, float, float, float]:
    origin = project.get('pixel_origin_px') if isinstance(project.get('pixel_origin_px'), (list, tuple)) else []
    bounds = project.get('pixel_bounds') if isinstance(project.get('pixel_bounds'), dict) else {}
    origin_x = _number(origin[0]) if len(origin) == 2 else 0.0
    origin_y = _number(origin[1]) if len(origin) == 2 else 0.0
    draw_w = _number(bounds.get('width_px')) or canvas_w
    draw_h = _number(bounds.get('height_px')) or canvas_h
    return origin_x or 0.0, origin_y or 0.0, draw_w if draw_w > 0 else canvas_w, draw_h if draw_h > 0 else canvas_h


def _room_box_from_raster(
    room: dict[str, Any],
    origin_x: float,
    origin_y: float,
    draw_w: float,
    draw_h: float,
) -> list[float] | None:
    bbox = room.get('bbox_px')
    if isinstance(bbox, (list, tuple)) and len(bbox) == 4:
        values = [_number(value) for value in bbox]
        if all(value is not None for value in values) and draw_w > 0 and draw_h > 0:
            x1, y1, x2, y2 = values
            if x2 < x1:
                x1, x2 = x2, x1
            if y2 < y1:
                y1, y2 = y2, y1
            x = _clamp((x1 - origin_x) / draw_w, 0.0, 1.0)
            y = _clamp((y1 - origin_y) / draw_h, 0.0, 1.0)
            width = min(_clamp((x2 - x1) / draw_w, 0.0, 1.0), 1.0 - x)
            height = min(_clamp((y2 - y1) / draw_h, 0.0, 1.0), 1.0 - y)
            if width > 1e-6 and height > 1e-6:
                return [round(x, 6), round(y, 6), round(width, 6), round(height, 6)]
    return None


def _map_ocr_lines_to_drawing(
    lines: list[dict[str, Any]],
    canvas_w: float,
    canvas_h: float,
    origin_x: float,
    origin_y: float,
    draw_w: float,
    draw_h: float,
) -> list[dict[str, Any]]:
    mapped = []
    for line in lines:
        x0, y0, x1, y1 = line['box']
        box = [
            (x0 * canvas_w - origin_x) / draw_w,
            (y0 * canvas_h - origin_y) / draw_h,
            (x1 * canvas_w - origin_x) / draw_w,
            (y1 * canvas_h - origin_y) / draw_h,
        ]
        mapped.append({**line, 'box': box})
    mapped.sort(key=lambda item: (round(item['box'][1], 3), item['box'][0]))
    return mapped


def _extract_label(text: str, dimension_span: tuple[int, int] | None) -> str | None:
    source = text
    if dimension_span:
        source = (text[:dimension_span[0]] + ' ' + text[dimension_span[1]:]).strip()
    source = _DIM_PAIR_RE.sub(' ', source)
    # Strip standalone dimension fragments like "6x", "12'x", "x8", "10'", "6x6'"
    source = re.sub(r"\b\d+(?:\.\d+)?\s*(?:'|’|′|\"|″)?\s*[x×]\s*(?:\d+(?:\.\d+)?\s*(?:'|’|′|\"|″)?)?", ' ', source, flags=re.I)
    source = re.sub(r"\b[x×]\s*\d+(?:\.\d+)?\s*(?:'|’|′|\"|″)?", ' ', source, flags=re.I)
    tokens = re.findall(r"[A-Za-z0-9][A-Za-z0-9'/&-]*", source)
    noise = {
        'ft', 'feet', 'foot', 'm', 'meter', 'meters', 'metre', 'metres',
        'x', 'by', 'size', 'area', 'dimension', 'dimensions', 'inch', 'inches',
    }
    cleaned_tokens = []
    for token in tokens:
        low = token.lower()
        if low in noise:
            continue
        # Keep pure room number suffix like "1" / "2" (for "Bedroom 1", "Bedroom 2")
        if re.fullmatch(r'\d{1,2}', low):
            cleaned_tokens.append(token)
            continue
        # Reject tokens like "6x", "12x", "x8", "12'", "a"
        if re.fullmatch(r"[\d'\"’′″x×./&-]+", low):
            continue
        if len(re.findall(r'[A-Za-z]', token)) < 2:
            continue
        cleaned_tokens.append(token)
    if not cleaned_tokens:
        return None
    alpha_words = [t for t in cleaned_tokens if len(re.findall(r'[A-Za-z]', t)) >= 2]
    if not alpha_words:
        return None
    label = re.sub(r'\s+', ' ', ' '.join(cleaned_tokens)).strip()
    if not label or len(label) < 2:
        return None
    if label.isupper():
        label = label.title()
        label = label.replace('Wc', 'WC')
    return label[:120]


def _parse_dimensions(text: str, default_unit: str | None = None) -> dict[str, Any] | None:
    for match in _DIM_PAIR_RE.finditer(text):
        unit = (
            _map_unit(match.group('wu'))
            or _map_unit(match.group('hu'))
            or _detect_unit(match.group(0))
            or default_unit
        )
        if not unit:
            continue
        width = float(match.group('w'))
        depth = float(match.group('h'))
        if match.group('wi'):
            width += float(match.group('wi')) / 12.0
        if match.group('hi'):
            depth += float(match.group('hi')) / 12.0
        if not _valid_written_size(width, depth, unit):
            continue
        return {
            'width': round(width, 3),
            'depth': round(depth, 3),
            'unit': unit,
            'span': match.span(0),
        }
    return None


def _type_from_label(label: str | None) -> str:
    if not label:
        return 'other'
    key = ' ' + re.sub(r'[^a-z0-9]+', ' ', label.lower()).strip() + ' '

    def has(words: tuple[str, ...]) -> bool:
        return any(f' {word} ' in key or key.strip().startswith(word + ' ') for word in words)

    if has(STAIRS_WORDS):
        return 'stairs'
    if has(BATHROOM_WORDS):
        return 'bathroom'
    if has(BEDROOM_WORDS):
        return 'bedroom'
    if has(KITCHEN_WORDS):
        return 'kitchen'
    if has(DINING_WORDS):
        return 'dining'
    if has(LIVING_WORDS):
        return 'living'
    if has(OFFICE_WORDS):
        return 'office'
    if has(GARAGE_WORDS):
        return 'garage'
    if has(BALCONY_WORDS):
        return 'balcony'
    if has(STORAGE_WORDS):
        return 'storage'
    if has(CORRIDOR_WORDS):
        return 'corridor'
    return 'other'


def _plane_point_from_px(
    point: Any,
    origin_x: float,
    origin_y: float,
    draw_w: float,
    draw_h: float,
) -> tuple[float, float] | None:
    if not isinstance(point, (list, tuple)) or len(point) != 2:
        return None
    px, py = _number(point[0]), _number(point[1])
    if px is None or py is None or draw_w <= 0 or draw_h <= 0:
        return None
    return _clamp((px - origin_x) / draw_w, 0.0, 1.0), _clamp((py - origin_y) / draw_h, 0.0, 1.0)


def _wall_and_pos(
    box: list[float],
    point: tuple[float, float],
    preferred_orientation: str | None = None,
) -> tuple[str, float, float]:
    x, y, width, height = box
    px, py = point
    distances = {
        'north': abs(py - y),
        'south': abs(py - (y + height)),
        'west': abs(px - x),
        'east': abs(px - (x + width)),
    }
    candidates = list(distances.keys())
    if preferred_orientation == 'horizontal':
        candidates = ['north', 'south']
    elif preferred_orientation == 'vertical':
        candidates = ['west', 'east']
    wall = min(candidates, key=lambda key: distances[key])
    if wall in ('north', 'south'):
        position = _clamp((px - x) / width, 0.0, 1.0)
    else:
        position = _clamp((py - y) / height, 0.0, 1.0)
    return wall, round(position, 6), distances[wall]


def _clamp_opening_pos(
    box: list[float],
    wall: str,
    pos: float,
    opening_width_m: float,
    footprint_w_m: float,
    footprint_d_m: float,
) -> float | None:
    span_m = box[2] * footprint_w_m if wall in ('north', 'south') else box[3] * footprint_d_m
    if span_m <= 0:
        return None
    margin_m = opening_width_m / 2.0 + CORNER_MARGIN_M
    if span_m < 2.0 * margin_m - 1e-4:
        return None
    min_pos = margin_m / span_m
    max_pos = 1.0 - min_pos
    return round(_clamp(pos, min_pos, max_pos), 6)


def _point_in_polygon(px: float, py: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    if n < 3:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > py) != (yj > py):
            x_intersect = (xj - xi) * (py - yi) / ((yj - yi) or 1e-12) + xi
            if px < x_intersect:
                inside = not inside
        j = i
    return inside


def _cluster_coords(values: list[float], tol: float) -> list[float]:
    if not values:
        return []
    ordered = sorted(values)
    clusters: list[list[float]] = [[ordered[0]]]
    for v in ordered[1:]:
        if v - clusters[-1][-1] <= tol:
            clusters[-1].append(v)
        else:
            clusters.append([v])
    return [sum(c) / len(c) for c in clusters]


def _room_polygon_norm(
    raw_room: dict[str, Any],
    origin_x: float,
    origin_y: float,
    draw_w: float,
    draw_h: float,
    footprint_w_m: float,
    footprint_d_m: float,
    scaled_w_ft: float,
    scaled_h_ft: float,
) -> list[tuple[float, float]] | None:
    poly_px = raw_room.get('polygon_px')
    if isinstance(poly_px, list) and len(poly_px) >= 4 and draw_w > 0 and draw_h > 0:
        pts: list[tuple[float, float]] = []
        for p in poly_px:
            if isinstance(p, (list, tuple)) and len(p) == 2:
                px, py = _number(p[0]), _number(p[1])
                if px is not None and py is not None:
                    pts.append((_clamp((px - origin_x) / draw_w, 0.0, 1.0), _clamp((py - origin_y) / draw_h, 0.0, 1.0)))
        if len(pts) >= 4:
            return pts
    poly_m = raw_room.get('polygon_m')
    if isinstance(poly_m, list) and len(poly_m) >= 4 and footprint_w_m > 0 and footprint_d_m > 0:
        pts = []
        for p in poly_m:
            if isinstance(p, (list, tuple)) and len(p) == 2:
                mx, my = _number(p[0]), _number(p[1])
                if mx is not None and my is not None:
                    pts.append((_clamp(mx / footprint_w_m, 0.0, 1.0), _clamp(my / footprint_d_m, 0.0, 1.0)))
        if len(pts) >= 4:
            return pts
    poly_ft = raw_room.get('polygon_ft')
    if isinstance(poly_ft, list) and len(poly_ft) >= 4 and scaled_w_ft > 0 and scaled_h_ft > 0:
        pts = []
        for p in poly_ft:
            if isinstance(p, (list, tuple)) and len(p) == 2:
                fx, fy = _number(p[0]), _number(p[1])
                if fx is not None and fy is not None:
                    pts.append((_clamp(fx / scaled_w_ft, 0.0, 1.0), _clamp(fy / scaled_h_ft, 0.0, 1.0)))
        if len(pts) >= 4:
            return pts
    return None


def _decompose_orthogonal_polygon(
    poly: list[tuple[float, float]],
    bbox_fallback: list[float],
    footprint_w_m: float,
    footprint_d_m: float,
) -> list[list[float]]:
    """Decompose a possibly non-convex orthogonal polygon into clean non-overlapping rectangles."""
    if len(poly) < 4:
        return [bbox_fallback]
    tol_x = 0.25 / max(footprint_w_m, 1.0)
    tol_y = 0.25 / max(footprint_d_m, 1.0)
    xs = _cluster_coords([p[0] for p in poly], tol_x)
    ys = _cluster_coords([p[1] for p in poly], tol_y)
    if len(xs) < 2 or len(ys) < 2:
        return [bbox_fallback]
    # Snap polygon vertices onto the clustered grid
    def _nearest(val: float, grid: list[float]) -> float:
        return min(grid, key=lambda g: abs(g - val))
    snapped = [(_nearest(p[0], xs), _nearest(p[1], ys)) for p in poly]
    # Build occupancy grid
    nx, ny = len(xs) - 1, len(ys) - 1
    occ: list[list[bool]] = []
    for r in range(ny):
        cy = (ys[r] + ys[r + 1]) / 2.0
        row = []
        for c in range(nx):
            cx = (xs[c] + xs[c + 1]) / 2.0
            row.append(_point_in_polygon(cx, cy, snapped))
        occ.append(row)
    # Greedily merge horizontal runs, then vertically merge matching column spans
    # For rooms with a central dominant strip (like plus-shape R04), prefer merging into
    # maximal vertical-or-horizontal rectangles that keep the central body intact.
    row_spans: list[list[tuple[int, int]]] = []
    for r in range(ny):
        spans: list[tuple[int, int]] = []
        c = 0
        while c < nx:
            if not occ[r][c]:
                c += 1
                continue
            start = c
            while c < nx and occ[r][c]:
                c += 1
            spans.append((start, c))
        row_spans.append(spans)
    active: dict[tuple[int, int], int] = {}
    rects: list[list[float]] = []
    for r in range(ny):
        current = set(row_spans[r])
        finished = [sp for sp in active if sp not in current]
        for sp in finished:
            r0 = active.pop(sp)
            c0, c1 = sp
            rects.append([xs[c0], ys[r0], xs[c1] - xs[c0], ys[r] - ys[r0]])
        for sp in current:
            if sp not in active:
                active[sp] = r
    for sp, r0 in active.items():
        c0, c1 = sp
        rects.append([xs[c0], ys[r0], xs[c1] - xs[c0], ys[ny] - ys[r0]])
    if not rects:
        return [bbox_fallback]
    # Drop tiny stub/sliver rectangles (e.g., R07's small bottom stub)
    # Wait: a horizontal strip of a plus-shape (height ~0.5m) is not a room either — drop slivers < 0.70m
    filtered = [
        rect for rect in rects
        if rect[2] * footprint_w_m >= 0.70 and rect[3] * footprint_d_m >= 0.70
    ]
    if not filtered:
        largest = max(rects, key=lambda r: r[2] * r[3])
        return [[round(v, 6) for v in largest]]
    # If there's only 1 big rectangle left (e.g., L-shape with tiny stub removed), return it!
    if len(filtered) == 1:
        return [[round(v, 6) for v in filtered[0]]]
    # Filter out secondary parts whose area is tiny compared to total (< 10%) unless they are hall arms >= 1.2m
    total_area = sum(r[2] * r[3] for r in filtered)
    kept = []
    for rect in filtered:
        area = rect[2] * rect[3]
        w_m, d_m = rect[2] * footprint_w_m, rect[3] * footprint_d_m
        if area / max(total_area, 1e-9) >= 0.08 or min(w_m, d_m) >= 1.15:
            kept.append(rect)
    if not kept:
        kept = [max(filtered, key=lambda r: r[2] * r[3])]
    kept.sort(key=lambda r: -(r[2] * r[3]))
    return [[round(v, 6) for v in r] for r in kept]


def _boxes_overlap(a: list[float], b: list[float], eps: float = 0.002) -> bool:
    return (
        min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]) > eps
        and min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]) > eps
    )


def _snap_and_resolve_rooms(
    rooms_local: list[dict[str, Any]],
    footprint_w_m: float,
    footprint_d_m: float,
) -> None:
    """Snap near-shared edges, resolve all overlaps, and enforce min dimension cleanly."""
    if len(rooms_local) <= 1:
        return
    min_w_norm = MIN_ROOM_M / max(footprint_w_m, 1.0)
    min_d_norm = MIN_ROOM_M / max(footprint_d_m, 1.0)
    gap_x = SNAP_GAP_M / max(footprint_w_m, 1.0)
    gap_y = SNAP_GAP_M / max(footprint_d_m, 1.0)

    def _resolve_overlaps() -> None:
        for _ in range(8):
            changed = False
            for i in range(len(rooms_local)):
                for j in range(i + 1, len(rooms_local)):
                    ra, rb = rooms_local[i], rooms_local[j]
                    a, b = ra['box'], rb['box']
                    ox = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
                    oy = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
                    if ox <= 0.001 or oy <= 0.001:
                        continue
                    if ox <= oy:
                        if a[0] < b[0]:
                            mid = (b[0] + (a[0] + a[2])) / 2.0
                            if (mid - a[0]) >= min_w_norm and ((b[0] + b[2]) - mid) >= min_w_norm:
                                a[2] = mid - a[0]
                                b[2] = (b[0] + b[2]) - mid
                                b[0] = mid
                            elif ra.get('is_split') and (b[0] - a[0]) >= min_w_norm:
                                a[2] = b[0] - a[0]
                            elif rb.get('is_split') and ((b[0] + b[2]) - (a[0] + a[2])) >= min_w_norm:
                                b[2] = (b[0] + b[2]) - (a[0] + a[2])
                                b[0] = a[0] + a[2]
                            elif (b[0] - a[0]) >= min_w_norm:
                                a[2] = b[0] - a[0]
                            else:
                                b[2] = max(0.01, (b[0] + b[2]) - (a[0] + a[2]))
                                b[0] = a[0] + a[2]
                        else:
                            mid = (a[0] + (b[0] + b[2])) / 2.0
                            if (mid - b[0]) >= min_w_norm and ((a[0] + a[2]) - mid) >= min_w_norm:
                                b[2] = mid - b[0]
                                a[2] = (a[0] + a[2]) - mid
                                a[0] = mid
                            elif rb.get('is_split') and (a[0] - b[0]) >= min_w_norm:
                                b[2] = a[0] - b[0]
                            elif ra.get('is_split') and ((a[0] + a[2]) - (b[0] + b[2])) >= min_w_norm:
                                a[2] = (a[0] + a[2]) - (b[0] + b[2])
                                a[0] = b[0] + b[2]
                            elif (a[0] - b[0]) >= min_w_norm:
                                b[2] = a[0] - b[0]
                            else:
                                a[2] = max(0.01, (a[0] + a[2]) - (b[0] + b[2]))
                                a[0] = b[0] + b[2]
                    else:
                        if a[1] < b[1]:
                            mid = (b[1] + (a[1] + a[3])) / 2.0
                            if (mid - a[1]) >= min_d_norm and ((b[1] + b[3]) - mid) >= min_d_norm:
                                a[3] = mid - a[1]
                                b[3] = (b[1] + b[3]) - mid
                                b[1] = mid
                            elif ra.get('is_split') and (b[1] - a[1]) >= min_d_norm:
                                a[3] = b[1] - a[1]
                            elif rb.get('is_split') and ((b[1] + b[3]) - (a[1] + a[3])) >= min_d_norm:
                                b[3] = (b[1] + b[3]) - (a[1] + a[3])
                                b[1] = a[1] + a[3]
                            elif (b[1] - a[1]) >= min_d_norm:
                                a[3] = b[1] - a[1]
                            else:
                                b[3] = max(0.01, (b[1] + b[3]) - (a[1] + a[3]))
                                b[1] = a[1] + a[3]
                        else:
                            mid = (a[1] + (b[1] + b[3])) / 2.0
                            if (mid - b[1]) >= min_d_norm and ((a[1] + a[3]) - mid) >= min_d_norm:
                                b[3] = mid - b[1]
                                a[3] = (a[1] + a[3]) - mid
                                a[1] = mid
                            elif rb.get('is_split') and (a[1] - b[1]) >= min_d_norm:
                                b[3] = a[1] - b[1]
                            elif ra.get('is_split') and ((a[1] + a[3]) - (b[1] + b[3])) >= min_d_norm:
                                a[3] = (a[1] + a[3]) - (b[1] + b[3])
                                a[1] = b[1] + b[3]
                            elif (a[1] - b[1]) >= min_d_norm:
                                b[3] = a[1] - b[1]
                            else:
                                a[3] = max(0.01, (a[1] + a[3]) - (b[1] + b[3]))
                                a[1] = b[1] + b[3]
                    ra['box'] = [round(_clamp(v, 0.0, 1.0), 6) for v in a]
                    rb['box'] = [round(_clamp(v, 0.0, 1.0), 6) for v in b]
                    changed = True
            if not changed:
                break

    # 1. Snap near-touching opposite edges (<= SNAP_GAP_M) first.
    for i in range(len(rooms_local)):
        for j in range(i + 1, len(rooms_local)):
            a, b = rooms_local[i]['box'], rooms_local[j]['box']
            y_ov = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
            if y_ov > 0.02:
                d_ab = b[0] - (a[0] + a[2])
                if 0 < d_ab <= gap_x:
                    mid = (a[0] + a[2] + b[0]) / 2.0
                    a[2] = round(mid - a[0], 6)
                    b[2] = round((b[0] + b[2]) - mid, 6)
                    b[0] = round(mid, 6)
                d_ba = a[0] - (b[0] + b[2])
                if 0 < d_ba <= gap_x:
                    mid = (b[0] + b[2] + a[0]) / 2.0
                    b[2] = round(mid - b[0], 6)
                    a[2] = round((a[0] + a[2]) - mid, 6)
                    a[0] = round(mid, 6)
            x_ov = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
            if x_ov > 0.02:
                d_ab = b[1] - (a[1] + a[3])
                if 0 < d_ab <= gap_y:
                    mid = (a[1] + a[3] + b[1]) / 2.0
                    a[3] = round(mid - a[1], 6)
                    b[3] = round((b[1] + b[3]) - mid, 6)
                    b[1] = round(mid, 6)
                d_ba = a[1] - (b[1] + b[3])
                if 0 < d_ba <= gap_y:
                    mid = (b[1] + b[3] + a[1]) / 2.0
                    b[3] = round(mid - b[1], 6)
                    a[3] = round((a[1] + a[3]) - mid, 6)
                    a[1] = round(mid, 6)

    # 2. Resolve all overlaps cleanly so no rooms intersect.
    _resolve_overlaps()

    # 3. Expand any undersized split part toward MIN_ROOM_M by borrowing from same-parent sibling first,
    #    then into free space (never overlapping another room).
    by_parent: dict[str, list[dict[str, Any]]] = {}
    for room in rooms_local:
        by_parent.setdefault(room.get('parent_id', room['id']), []).append(room)

    for room in rooms_local:
        box = room['box']
        siblings = [s for s in by_parent.get(room.get('parent_id', room['id']), []) if s is not room]
        if box[3] < min_d_norm:
            need = min_d_norm - box[3]
            borrowed = False
            for sib in siblings:
                sb = sib['box']
                x_ov = min(box[0] + box[2], sb[0] + sb[2]) - max(box[0], sb[0])
                if x_ov < 0.05:
                    continue
                # Split part is north of sibling
                if abs((box[1] + box[3]) - sb[1]) <= 0.03 and sb[3] - need >= min_d_norm:
                    box[3] = round(box[3] + need, 6)
                    sb[1] = round(sb[1] + need, 6)
                    sb[3] = round(sb[3] - need, 6)
                    borrowed = True
                    break
                # Split part is south of sibling
                if abs(box[1] - (sb[1] + sb[3])) <= 0.03 and sb[3] - need >= min_d_norm:
                    box[1] = round(box[1] - need, 6)
                    box[3] = round(box[3] + need, 6)
                    sb[3] = round(sb[3] - need, 6)
                    borrowed = True
                    break
            if not borrowed:
                for cand in (
                    [box[0], box[1], box[2], min(1.0 - box[1], box[3] + need)],
                    [box[0], max(0.0, box[1] - need), box[2], min(1.0 - max(0.0, box[1] - need), box[3] + need)],
                ):
                    if cand[3] >= min_d_norm - 0.005 and not any(
                        other is not room and _boxes_overlap(cand, other['box'], eps=0.002) for other in rooms_local
                    ):
                        room['box'] = [round(v, 6) for v in cand]
                        break
        if box[2] < min_w_norm:
            need = min_w_norm - box[2]
            for cand in (
                [box[0], box[1], min(1.0 - box[0], box[2] + need), box[3]],
                [max(0.0, box[0] - need), box[1], min(1.0 - max(0.0, box[0] - need), box[2] + need), box[3]],
            ):
                if cand[2] >= min_w_norm - 0.005 and not any(
                    other is not room and _boxes_overlap(cand, other['box'], eps=0.002) for other in rooms_local
                ):
                    room['box'] = [round(v, 6) for v in cand]
                    break

    # 4. Final overlap pass (guarantees zero overlaps after any adjustment).
    _resolve_overlaps()


def _shared_wall_between(
    box_a: list[float],
    box_b: list[float],
    footprint_w_m: float,
    footprint_d_m: float,
    tol_m: float = 0.06,
) -> tuple[str, float, float] | None:
    """Return (wall_of_a, pos_on_a, overlap_m) if two boxes share a wall segment."""
    tx = tol_m / max(footprint_w_m, 1.0)
    ty = tol_m / max(footprint_d_m, 1.0)
    # a.east == b.west
    if abs((box_a[0] + box_a[2]) - box_b[0]) <= tx:
        lo = max(box_a[1], box_b[1])
        hi = min(box_a[1] + box_a[3], box_b[1] + box_b[3])
        ov_m = (hi - lo) * footprint_d_m
        if ov_m >= DOOR_WIDTH_M + 2 * CORNER_MARGIN_M - 0.01:
            pos = ((lo + hi) / 2.0 - box_a[1]) / box_a[3]
            return 'east', round(_clamp(pos, 0.0, 1.0), 6), ov_m
    # a.west == b.east
    if abs(box_a[0] - (box_b[0] + box_b[2])) <= tx:
        lo = max(box_a[1], box_b[1])
        hi = min(box_a[1] + box_a[3], box_b[1] + box_b[3])
        ov_m = (hi - lo) * footprint_d_m
        if ov_m >= DOOR_WIDTH_M + 2 * CORNER_MARGIN_M - 0.01:
            pos = ((lo + hi) / 2.0 - box_a[1]) / box_a[3]
            return 'west', round(_clamp(pos, 0.0, 1.0), 6), ov_m
    # a.south == b.north
    if abs((box_a[1] + box_a[3]) - box_b[1]) <= ty:
        lo = max(box_a[0], box_b[0])
        hi = min(box_a[0] + box_a[2], box_b[0] + box_b[2])
        ov_m = (hi - lo) * footprint_w_m
        if ov_m >= DOOR_WIDTH_M + 2 * CORNER_MARGIN_M - 0.01:
            pos = ((lo + hi) / 2.0 - box_a[0]) / box_a[2]
            return 'south', round(_clamp(pos, 0.0, 1.0), 6), ov_m
    # a.north == b.south
    if abs(box_a[1] - (box_b[1] + box_b[3])) <= ty:
        lo = max(box_a[0], box_b[0])
        hi = min(box_a[0] + box_a[2], box_b[0] + box_b[2])
        ov_m = (hi - lo) * footprint_w_m
        if ov_m >= DOOR_WIDTH_M + 2 * CORNER_MARGIN_M - 0.01:
            pos = ((lo + hi) / 2.0 - box_a[0]) / box_a[2]
            return 'north', round(_clamp(pos, 0.0, 1.0), 6), ov_m
    return None


def _opening_orientation(raw_opening: dict[str, Any]) -> str | None:
    seg = raw_opening.get('segment_px')
    if isinstance(seg, (list, tuple)) and len(seg) == 2:
        p0, p1 = seg
        if isinstance(p0, (list, tuple)) and isinstance(p1, (list, tuple)) and len(p0) == 2 and len(p1) == 2:
            x0, y0 = _number(p0[0]), _number(p0[1])
            x1, y1 = _number(p1[0]), _number(p1[1])
            if None not in (x0, y0, x1, y1):
                dx, dy = abs(x1 - x0), abs(y1 - y0)
                if dx > 1e-3 or dy > 1e-3:
                    return 'horizontal' if dx >= dy else 'vertical'
    return None


def _opening_world_pos(
    box: list[float],
    wall: str,
    pos: float,
    footprint_w_m: float,
    footprint_d_m: float,
) -> tuple[str, float, float]:
    """Return (axis, fixed_m, center_m) in top-down metric coordinates."""
    if wall == 'north':
        return 'x', box[1] * footprint_d_m, (box[0] + pos * box[2]) * footprint_w_m
    if wall == 'south':
        return 'x', (box[1] + box[3]) * footprint_d_m, (box[0] + pos * box[2]) * footprint_w_m
    if wall == 'west':
        return 'y', box[0] * footprint_w_m, (box[1] + pos * box[3]) * footprint_d_m
    return 'y', (box[0] + box[2]) * footprint_w_m, (box[1] + pos * box[3]) * footprint_d_m


def _overlaps_existing_opening(
    axis: str,
    fixed_m: float,
    center_m: float,
    width_m: float,
    existing: list[tuple[str, float, float, float]],
    gap_m: float = 0.05,
) -> bool:
    for e_axis, e_fixed, e_center, e_width in existing:
        if e_axis != axis:
            continue
        if abs(e_fixed - fixed_m) <= 0.12 and abs(e_center - center_m) < (width_m + e_width) / 2.0 + gap_m:
            return True
    return False


def _recover_free_space_box(
    center: tuple[float, float],
    existing_boxes: list[list[float]],
    footprint_w_m: float,
    footprint_d_m: float,
) -> list[float] | None:
    """Expand a point (cx, cy) into the largest axis-aligned free rectangle not overlapping existing_boxes."""
    cx, cy = center
    if not (0.0 <= cx <= 1.0 and 0.0 <= cy <= 1.0):
        return None
    # Verify center is not already inside any existing box
    for b in existing_boxes:
        if b[0] <= cx <= b[0] + b[2] and b[1] <= cy <= b[1] + b[3]:
            return None
    # First expand horizontally at y = cy
    x0, x1 = 0.0, 1.0
    for b in existing_boxes:
        if b[1] <= cy <= b[1] + b[3]:
            if b[0] + b[2] <= cx:
                x0 = max(x0, b[0] + b[2])
            if b[0] >= cx:
                x1 = min(x1, b[0])
    # Next expand vertically within [x0, x1]
    y0, y1 = 0.0, 1.0
    for b in existing_boxes:
        if min(x1, b[0] + b[2]) - max(x0, b[0]) > 0.01:
            if b[1] + b[3] <= cy:
                y0 = max(y0, b[1] + b[3])
            if b[1] >= cy:
                y1 = min(y1, b[1])
    # Re-tighten horizontally across the full [y0, y1] band to guarantee zero overlap
    for b in existing_boxes:
        if min(y1, b[1] + b[3]) - max(y0, b[1]) > 0.01:
            if b[0] + b[2] <= cx:
                x0 = max(x0, b[0] + b[2])
            elif b[0] >= cx:
                x1 = min(x1, b[0])
    w, h = x1 - x0, y1 - y0
    if w * footprint_w_m < MIN_ROOM_M or h * footprint_d_m < MIN_ROOM_M:
        return None
    # Sanity: ensure no existing box overlaps the recovered rectangle
    cand = [round(x0, 6), round(y0, 6), round(w, 6), round(h, 6)]
    if any(_boxes_overlap(cand, b, eps=0.002) for b in existing_boxes):
        return None
    return cand


def _merge_undersized_adjacent_rooms(
    rooms_local: list[dict[str, Any]],
    parent_to_ids: dict[str, list[str]],
    footprint_w_m: float,
    footprint_d_m: float,
) -> dict[str, str]:
    """Merge pairs of adjacent undersized rooms (e.g., over-split Bathroom R06+R07).

    Returns a mapping of removed room_id -> kept room_id so doors/windows remap cleanly.
    """
    remap: dict[str, str] = {}
    min_w_norm = MIN_ROOM_M / max(footprint_w_m, 1.0)
    min_d_norm = MIN_ROOM_M / max(footprint_d_m, 1.0)
    changed = True
    while changed:
        changed = False
        for i in range(len(rooms_local)):
            ra = rooms_local[i]
            ba = ra['box']
            if ba[2] >= min_w_norm and ba[3] >= min_d_norm:
                continue
            for j in range(i + 1, len(rooms_local)):
                rb = rooms_local[j]
                bb = rb['box']
                if bb[2] >= min_w_norm and bb[3] >= min_d_norm:
                    continue
                # Never merge split siblings of the same parent polygon here.
                if ra.get('parent_id') == rb.get('parent_id'):
                    continue
                x_ov = min(ba[0] + ba[2], bb[0] + bb[2]) - max(ba[0], bb[0])
                y_ov = min(ba[1] + ba[3], bb[1] + bb[3]) - max(ba[1], bb[1])
                max_w = max(ba[2], bb[2])
                max_d = max(ba[3], bb[3])
                vert_gap = max(bb[1] - (ba[1] + ba[3]), ba[1] - (bb[1] + bb[3]))
                horiz_gap = max(bb[0] - (ba[0] + ba[2]), ba[0] - (bb[0] + bb[2]))
                # Adjacent vertically with strong horizontal alignment (e.g., split bathroom)
                can_merge_v = (
                    ba[3] < min_d_norm and bb[3] < min_d_norm
                    and x_ov >= 0.70 * max_w
                    and vert_gap <= 0.04
                )
                # Adjacent horizontally with strong vertical alignment
                can_merge_h = (
                    ba[2] < min_w_norm and bb[2] < min_w_norm
                    and y_ov >= 0.70 * max_d
                    and horiz_gap <= 0.04
                )
                if not (can_merge_v or can_merge_h):
                    continue
                x0 = min(ba[0], bb[0])
                y0 = min(ba[1], bb[1])
                x1 = max(ba[0] + ba[2], bb[0] + bb[2])
                y1 = max(ba[1] + ba[3], bb[1] + bb[3])
                ra['box'] = [round(x0, 6), round(y0, 6), round(x1 - x0, 6), round(y1 - y0, 6)]
                ra['lines'] = list(ra.get('lines') or []) + list(rb.get('lines') or [])
                removed_id = rb['id']
                kept_id = ra['id']
                remap[removed_id] = kept_id
                # Also point removed room's parent_id to kept_id
                rem_parent = rb.get('parent_id', removed_id)
                if rem_parent in parent_to_ids:
                    parent_to_ids[rem_parent] = [kept_id if pid == removed_id else pid for pid in parent_to_ids[rem_parent]]
                rooms_local.pop(j)
                changed = True
                break
            if changed:
                break
    return remap


def _role_fallback(role: str | None, is_split: bool = False, has_lounge: bool = False) -> tuple[str | None, str]:
    role_key = str(role or '').strip().lower()
    if role_key == 'circulation_candidate':
        if is_split or has_lounge:
            return 'Hall', 'corridor'
        return 'Lounge', 'living'
    if role_key == 'service_candidate':
        return 'Kitchen', 'kitchen'
    return None, 'other'


def build_local_raster_packet(
    raster: dict[str, Any],
    note: str | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Convert Raster2Seq output + OCR into a valid FloorPlanAnalysis packet without Groq."""
    if not isinstance(raster, dict) or not isinstance(raster.get('rooms'), list) or not raster['rooms']:
        raise ValueError('Raster2Seq rooms missing hain; pehle image ko Raster2Seq se process karein.')

    project = raster.get('project') if isinstance(raster.get('project'), dict) else {}
    canvas = project.get('raster_canvas') if isinstance(project.get('raster_canvas'), dict) else {}
    canvas_w = _number(canvas.get('width_px')) or 256.0
    canvas_h = _number(canvas.get('height_px')) or 256.0
    origin_x, origin_y, draw_w, draw_h = _drawing_extent(project, canvas_w, canvas_h)
    plot_width_ft = _number(project.get('plot_width_ft')) or 33.0
    plot_length_ft = _number(project.get('plot_length_ft')) or 40.0
    scale_info = project.get('scale_ft_per_px') if isinstance(project.get('scale_ft_per_px'), dict) else {}
    uniform_scale = _number(scale_info.get('uniform'))
    scaled_width_ft = round(draw_w * uniform_scale, 2) if uniform_scale and uniform_scale > 0 else plot_width_ft
    scaled_length_ft = round(draw_h * uniform_scale, 2) if uniform_scale and uniform_scale > 0 else plot_length_ft
    footprint_w_m = max(scaled_width_ft * FT_TO_M, 1.0)
    footprint_d_m = max(scaled_length_ft * FT_TO_M, 1.0)

    warnings: list[str] = []
    ocr = raster.get('ocr') if isinstance(raster.get('ocr'), dict) else None
    lines = _ocr_lines(ocr)
    lines = _map_ocr_lines_to_drawing(lines, canvas_w, canvas_h, origin_x, origin_y, draw_w, draw_h)
    if not lines:
        warnings.append('OCR text nahi mila; room names OCR ke baghair assign kiye gaye hain.')

    rooms_local: list[dict[str, Any]] = []
    parent_to_ids: dict[str, list[str]] = {}
    for raw_room in raster['rooms']:
        if not isinstance(raw_room, dict):
            continue
        room_id = str(raw_room.get('id') or '')
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,32}', room_id):
            continue
        bbox = _room_box_from_raster(raw_room, origin_x, origin_y, draw_w, draw_h)
        if not bbox:
            warnings.append(f'{room_id}: Raster2Seq bbox invalid thi; room skip kiya gaya.')
            continue
        poly_norm = _room_polygon_norm(
            raw_room, origin_x, origin_y, draw_w, draw_h,
            footprint_w_m, footprint_d_m, scaled_width_ft, scaled_length_ft,
        )
        if poly_norm:
            rects = _decompose_orthogonal_polygon(poly_norm, bbox, footprint_w_m, footprint_d_m)
        else:
            rects = [bbox]
        parent_to_ids[room_id] = []
        for idx, rect in enumerate(rects):
            part_id = room_id if idx == 0 else f'{room_id}_{chr(97 + idx - 1)}'
            parent_to_ids[room_id].append(part_id)
            rooms_local.append({
                'id': part_id,
                'parent_id': room_id,
                'is_split': idx > 0,
                'raw': raw_room,
                'box': list(rect),
                'lines': [],
            })
    if not rooms_local:
        raise ValueError('Raster2Seq output mein valid room boxes nahi mile.')

    merged_remap = _merge_undersized_adjacent_rooms(rooms_local, parent_to_ids, footprint_w_m, footprint_d_m)
    if merged_remap:
        for removed_id, kept_id in merged_remap.items():
            warnings.append(f'{removed_id}: chhota split room {kept_id} mein merge kiya gaya.')
    _snap_and_resolve_rooms(rooms_local, footprint_w_m, footprint_d_m)
    room_boxes: dict[str, list[float]] = {room['id']: room['box'] for room in rooms_local}
    room_by_id = {room['id']: room for room in rooms_local}

    unassigned_lines: list[dict[str, Any]] = []
    for line in lines:
        center = _box_center(line['box'])
        matches = [
            room for room in rooms_local
            if _point_in_box(center, [room['box'][0], room['box'][1], room['box'][0] + room['box'][2], room['box'][1] + room['box'][3]])
        ]
        if matches:
            selected = min(matches, key=lambda room: room['box'][2] * room['box'][3])
            selected['lines'].append(line)
        else:
            nearest = min(
                rooms_local,
                key=lambda room: _point_box_distance(
                    center,
                    [room['box'][0], room['box'][1], room['box'][0] + room['box'][2], room['box'][1] + room['box'][3]],
                ),
            )
            distance = _point_box_distance(
                center,
                [nearest['box'][0], nearest['box'][1], nearest['box'][0] + nearest['box'][2], nearest['box'][1] + nearest['box'][3]],
            )
            if distance <= 0.035:
                nearest['lines'].append(line)
            else:
                unassigned_lines.append(line)

    all_text = ' '.join(line['text'] for line in lines)
    detected_unit = _detect_unit(all_text)
    plan_total_text = None
    plan_lines = []
    for line in unassigned_lines:
        plan_lines.append(line['text'])
        dims = _parse_dimensions(line['text'], detected_unit)
        if _is_plausible_footprint_dims(dims) and plan_total_text is None:
            plan_total_text = line['text']
    for line in lines:
        if line in unassigned_lines:
            continue
        if re.search(r'\b(?:plot|total|overall|floor plan|ground floor|scale)\b', line['text'], re.I):
            plan_lines.append(line['text'])
    if plan_total_text is None:
        for line in lines:
            dims = _parse_dimensions(line['text'], detected_unit)
            if _is_plausible_footprint_dims(dims) and re.search(r'\b(?:plot|total|overall)\b', line['text'], re.I):
                plan_total_text = line['text']
                break

    # Two-pass labeling: OCR labels first, then role fallbacks (so we never duplicate "Lounge").
    room_ocr_meta: list[dict[str, Any]] = []
    for room in rooms_local:
        best_label = None
        best_score = -1.0
        dims = None
        for line in sorted(room['lines'], key=lambda item: (-item['conf'], item['box'][1], item['box'][0])):
            parsed = _parse_dimensions(line['text'], detected_unit)
            if dims is None and parsed:
                dims = parsed
            label = _extract_label(line['text'], parsed['span'] if parsed else None)
            if not label:
                continue
            score = len(label) + max(0.0, line['conf']) / 20.0
            if _type_from_label(label) != 'other':
                score += 50.0
            if score > best_score:
                best_score = score
                best_label = label
        room_ocr_meta.append({
            'label': best_label,
            'type': _type_from_label(best_label),
            'dims': dims,
        })

    has_lounge = any(
        meta['label'] and re.search(r'\blounge\b', meta['label'], re.I)
        for meta in room_ocr_meta
    )

    rooms_packet: list[dict[str, Any]] = []
    semantic_rooms: list[dict[str, Any]] = []
    for room, meta in zip(rooms_local, room_ocr_meta):
        room_id = room['id']
        raw_room = room['raw']
        best_label = meta['label']
        local_type = meta['type']
        dims = meta['dims']
        if not best_label:
            fallback_name, fallback_type = _role_fallback(
                raw_room.get('role'),
                is_split=room.get('is_split', False),
                has_lounge=has_lounge,
            )
            if fallback_name:
                best_label = fallback_name
                local_type = fallback_type
        written_size = None
        if dims:
            written_size = _written_size(dims['width'], dims['depth'], dims['unit'])
        confidence = 0.88 if best_label and local_type != 'other' else 0.65 if best_label else 0.35
        if written_size is None and dims:
            confidence = round(max(0.2, confidence - 0.15), 2)
        rooms_packet.append({
            'id': room_id,
            'name': best_label or 'Unlabeled room',
            'type': local_type,
            'box': room['box'],
            'written_size': written_size,
            'confidence': round(confidence, 2),
        })
        semantic_rooms.append({
            'id': room_id,
            'box': [round(value, 4) for value in room['box']],
            'area_sqft': raw_room.get('area_sqft'),
            'ocr_lines': [line['text'][:180] for line in sorted(room['lines'], key=lambda item: (item['box'][1], item['box'][0]))[:8]],
            'local_name': best_label,
            'local_type': local_type,
            'local_written_size': written_size,
        })
        if not best_label:
            warnings.append(f'{room_id}: OCR label nahi mila; "Unlabeled room" rakha gaya.')

    # Drop extra unlabeled spaces only when OCR text was found and other rooms have labels.
    has_any_real_label = any(
        room['name'] != 'Unlabeled room' for room in rooms_packet
    )
    if lines and has_any_real_label:
        dropped_ids = {
            room['id'] for room in rooms_packet
            if room['name'] == 'Unlabeled room' and room['type'] == 'other'
        }
        if dropped_ids:
            rooms_packet = [room for room in rooms_packet if room['id'] not in dropped_ids]
            semantic_rooms = [room for room in semantic_rooms if room['id'] not in dropped_ids]
            rooms_local = [room for room in rooms_local if room['id'] not in dropped_ids]
            for rid in dropped_ids:
                room_boxes.pop(rid, None)
                room_by_id.pop(rid, None)
                warnings.append(f'{rid}: koi OCR label nahi mila; extra unlabeled room skip kiya gaya.')
            for parent_id in list(parent_to_ids.keys()):
                parent_to_ids[parent_id] = [pid for pid in parent_to_ids[parent_id] if pid not in dropped_ids]
                if not parent_to_ids[parent_id]:
                    parent_to_ids.pop(parent_id, None)

    # Recover missing rooms when OCR clearly found a real room label inside an empty free-space gap.
    seen_types = {room['type'] for room in rooms_packet if room['type'] != 'other'}
    seen_names_lower = {room['name'].lower() for room in rooms_packet}
    recovered_count = 0
    for line in unassigned_lines:
        if line.get('conf', 0.0) < 55.0:
            continue
        parsed = _parse_dimensions(line['text'], detected_unit)
        missing_label = _extract_label(line['text'], parsed['span'] if parsed else None)
        if not missing_label:
            continue
        missing_type = _type_from_label(missing_label)
        if missing_type == 'other' or missing_label.lower() in seen_names_lower:
            continue
        if missing_type in seen_types and 'drawing' not in missing_label.lower():
            continue
        center = _box_center(line['box'])
        recovered_box = _recover_free_space_box(
            center, list(room_boxes.values()), footprint_w_m, footprint_d_m,
        )
        if not recovered_box:
            warnings.append(
                f'OCR mein "{missing_label}" mila lekin Raster2Seq ne iska room box miss kar diya.'
            )
            seen_names_lower.add(missing_label.lower())
            continue
        # Optionally pick written_size from the same or closest dimension-only OCR line inside recovered_box
        written_size = None
        if parsed:
            written_size = _written_size(parsed['width'], parsed['depth'], parsed['unit'])
        if written_size is None:
            for other_line in unassigned_lines:
                if other_line is line:
                    continue
                other_center = _box_center(other_line['box'])
                if _point_in_box(other_center, [recovered_box[0], recovered_box[1], recovered_box[0] + recovered_box[2], recovered_box[1] + recovered_box[3]]):
                    other_parsed = _parse_dimensions(other_line['text'], detected_unit)
                    if other_parsed:
                        written_size = _written_size(other_parsed['width'], other_parsed['depth'], other_parsed['unit'])
                        if written_size:
                            break
        # Respect OCR written_size aspect/bounds if it fits completely inside the free space without overlapping
        if written_size:
            factor = FT_TO_M if written_size['unit'] == 'ft' else 1.0
            target_w = (written_size['width'] * factor) / footprint_w_m
            target_d = (written_size['depth'] * factor) / footprint_d_m
            rx, ry, rw, rh = recovered_box
            if MIN_ROOM_M / footprint_w_m <= target_w <= rw + 0.02 and MIN_ROOM_M / footprint_d_m <= target_d <= rh + 0.02:
                fit_w = min(target_w, rw)
                fit_d = min(target_d, rh)
                # Anchor near the nearest inner wall (closest to the center of the building) so shared walls touch cleanly!
                fit_x = rx if center[0] <= rx + rw / 2.0 or rx > 0.35 else rx + (rw - fit_w)
                fit_y = ry if center[1] <= ry + rh / 2.0 else ry + (rh - fit_d)
                recovered_box = [round(fit_x, 6), round(fit_y, 6), round(fit_w, 6), round(fit_d, 6)]
        recovered_count += 1
        rec_id = f'R_rec_{recovered_count}'
        rec_entry = {
            'id': rec_id,
            'parent_id': rec_id,
            'is_split': False,
            'raw': {'id': rec_id, 'role': 'room_candidate'},
            'box': recovered_box,
            'lines': [line],
        }
        rooms_local.append(rec_entry)
        room_boxes[rec_id] = recovered_box
        room_by_id[rec_id] = rec_entry
        parent_to_ids[rec_id] = [rec_id]
        rooms_packet.append({
            'id': rec_id,
            'name': missing_label,
            'type': missing_type,
            'box': recovered_box,
            'written_size': written_size,
            'confidence': 0.82,
        })
        semantic_rooms.append({
            'id': rec_id,
            'box': [round(value, 4) for value in recovered_box],
            'area_sqft': None,
            'ocr_lines': [line['text'][:180]],
            'local_name': missing_label,
            'local_type': missing_type,
            'local_written_size': written_size,
        })
        seen_names_lower.add(missing_label.lower())
        seen_types.add(missing_type)
        warnings.append(f'OCR label "{missing_label}" ke liye khali space mein room box ({rec_id}) recover kiya gaya.')

    # --- Openings: doors & windows ---
    placed_openings: list[tuple[str, float, float, float]] = []
    doors_packet: list[dict[str, Any]] = []

    def _resolve_candidates(raw_ids: list[str]) -> list[str]:
        expanded: list[str] = []
        for rid in raw_ids:
            for part_id in parent_to_ids.get(rid, [rid]):
                if part_id in room_by_id and part_id not in expanded:
                    expanded.append(part_id)
        return expanded

    for raw_door in raster.get('doors', []) if isinstance(raster.get('doors'), list) else []:
        if not isinstance(raw_door, dict):
            continue
        door_label = str(raw_door.get('id') or 'Door')
        point = _plane_point_from_px(raw_door.get('center_px'), origin_x, origin_y, draw_w, draw_h)
        if point is None:
            warnings.append(f'{door_label}: center missing; skip kiya gaya.')
            continue
        raw_parents = [str(r) for r in (raw_door.get('rooms') or []) if str(r) in parent_to_ids or str(r) in room_by_id]
        candidates = _resolve_candidates(raw_parents)
        if not candidates:
            warnings.append(f'{door_label}: koi room match nahi hua; skip kiya gaya.')
            continue
        orient = _opening_orientation(raw_door)

        if len(raw_parents) >= 2:
            # Interior door connecting two distinct parent rooms — find the best shared wall segment!
            p_a, p_b = raw_parents[0], raw_parents[1]
            parts_a = parent_to_ids.get(p_a, [p_a])
            parts_b = parent_to_ids.get(p_b, [p_b])
            best_pair = None
            for a_id in parts_a:
                for b_id in parts_b:
                    shared = _shared_wall_between(room_boxes[a_id], room_boxes[b_id], footprint_w_m, footprint_d_m, tol_m=0.15)
                    if not shared:
                        continue
                    wall, wall_pos, ov_m = shared
                    # Check proximity to original door point
                    _, fixed_m, center_m = _opening_world_pos(room_boxes[a_id], wall, wall_pos, footprint_w_m, footprint_d_m)
                    pt_x_m, pt_y_m = point[0] * footprint_w_m, point[1] * footprint_d_m
                    axis = 'x' if wall in ('north', 'south') else 'y'
                    dist_m = abs(pt_y_m - fixed_m) + abs(pt_x_m - center_m) if axis == 'x' else abs(pt_x_m - fixed_m) + abs(pt_y_m - center_m)
                    # Prefer placing along the overlapping segment near point
                    pos = _clamp_opening_pos(room_boxes[a_id], wall, wall_pos, DOOR_WIDTH_M, footprint_w_m, footprint_d_m)
                    if pos is None:
                        continue
                    score = (0 if (orient is None or (orient == 'horizontal') == (axis == 'x')) else 1, dist_m)
                    if best_pair is None or score < best_pair[0]:
                        best_pair = (score, a_id, b_id, wall, pos)
            if best_pair is None:
                warnings.append(f'{door_label}: shared wall nahi mili; door skip kiya gaya.')
                continue
            _, owner_id, other_id, wall, pos = best_pair
            axis, fixed_m, center_m = _opening_world_pos(room_boxes[owner_id], wall, pos, footprint_w_m, footprint_d_m)
            if _overlaps_existing_opening(axis, fixed_m, center_m, DOOR_WIDTH_M, placed_openings):
                warnings.append(f'{door_label}: overlapping door drop kiya gaya.')
                continue
            placed_openings.append((axis, fixed_m, center_m, DOOR_WIDTH_M))
            doors_packet.append({
                'room_id': owner_id,
                'wall': wall,
                'pos': pos,
                'connects_to': other_id,
                'entrance': False,
            })
        else:
            # Single-parent door: drop if it is a false interior door (far from any exterior edge)
            parent_id = raw_parents[0]
            parts = parent_to_ids.get(parent_id, [parent_id])
            best_ext = None
            for part_id in parts:
                box = room_boxes[part_id]
                wall, raw_pos, dist_norm = _wall_and_pos(box, point, preferred_orientation=orient)
                dist_m = dist_norm * (footprint_d_m if wall in ('north', 'south') else footprint_w_m)
                if dist_m > 0.75:
                    continue
                pos = _clamp_opening_pos(box, wall, raw_pos, DOOR_WIDTH_M, footprint_w_m, footprint_d_m)
                if pos is None:
                    continue
                axis, fixed_m, center_m = _opening_world_pos(box, wall, pos, footprint_w_m, footprint_d_m)
                # Reject if this wall actually faces another room (false interior door)
                if any(
                    other_id != part_id and _shared_wall_between(box, other_box, footprint_w_m, footprint_d_m, tol_m=0.15)
                    and _shared_wall_between(box, other_box, footprint_w_m, footprint_d_m, tol_m=0.15)[0] == wall
                    for other_id, other_box in room_boxes.items()
                ):
                    continue
                cand = (dist_m, part_id, wall, pos, axis, fixed_m, center_m)
                if best_ext is None or cand[0] < best_ext[0]:
                    best_ext = cand
            if best_ext is None:
                warnings.append(f'{door_label}: false interior door drop kiya gaya.')
                continue
            _, owner_id, wall, pos, axis, fixed_m, center_m = best_ext
            if _overlaps_existing_opening(axis, fixed_m, center_m, DOOR_WIDTH_M, placed_openings):
                warnings.append(f'{door_label}: overlapping door drop kiya gaya.')
                continue
            placed_openings.append((axis, fixed_m, center_m, DOOR_WIDTH_M))
            doors_packet.append({
                'room_id': owner_id,
                'wall': wall,
                'pos': pos,
                'connects_to': None,
                'entrance': False,
            })

    # Add synthetic interior doors connecting split parts of the same parent room (e.g., R04 Lounge <-> Hall arms)
    for parent_id, part_ids in parent_to_ids.items():
        if len(part_ids) < 2:
            continue
        main_id = part_ids[0]
        for sub_id in part_ids[1:]:
            shared = _shared_wall_between(room_boxes[main_id], room_boxes[sub_id], footprint_w_m, footprint_d_m, tol_m=0.15)
            if not shared:
                continue
            wall, wall_pos, _ = shared
            pos = _clamp_opening_pos(room_boxes[main_id], wall, wall_pos, DOOR_WIDTH_M, footprint_w_m, footprint_d_m)
            if pos is None:
                continue
            axis, fixed_m, center_m = _opening_world_pos(room_boxes[main_id], wall, pos, footprint_w_m, footprint_d_m)
            if _overlaps_existing_opening(axis, fixed_m, center_m, DOOR_WIDTH_M, placed_openings):
                continue
            placed_openings.append((axis, fixed_m, center_m, DOOR_WIDTH_M))
            doors_packet.append({
                'room_id': main_id,
                'wall': wall,
                'pos': pos,
                'connects_to': sub_id,
                'entrance': False,
            })

    windows_packet: list[dict[str, Any]] = []
    for raw_window in raster.get('windows', []) if isinstance(raster.get('windows'), list) else []:
        if not isinstance(raw_window, dict):
            continue
        win_label = str(raw_window.get('id') or 'Window')
        parent_id = str(raw_window.get('room_id') or '')
        if parent_id not in parent_to_ids and parent_id not in room_by_id:
            warnings.append(f'{win_label}: room missing; skip kiya gaya.')
            continue
        point = _plane_point_from_px(raw_window.get('center_px'), origin_x, origin_y, draw_w, draw_h)
        if point is None:
            warnings.append(f'{win_label}: center missing; skip kiya gaya.')
            continue
        orient = _opening_orientation(raw_window)
        parts = parent_to_ids.get(parent_id, [parent_id])
        best_win = None
        for part_id in parts:
            box = room_boxes[part_id]
            wall, raw_pos, dist_norm = _wall_and_pos(box, point, preferred_orientation=orient)
            dist_m = dist_norm * (footprint_d_m if wall in ('north', 'south') else footprint_w_m)
            if dist_m > 0.85:
                continue
            pos = _clamp_opening_pos(box, wall, raw_pos, WINDOW_WIDTH_M, footprint_w_m, footprint_d_m)
            if pos is None:
                continue
            # Reject interior windows (wall shared with another room)
            if any(
                other_id != part_id and (sw := _shared_wall_between(box, other_box, footprint_w_m, footprint_d_m, tol_m=0.15))
                and sw[0] == wall
                for other_id, other_box in room_boxes.items()
            ):
                continue
            axis, fixed_m, center_m = _opening_world_pos(box, wall, pos, footprint_w_m, footprint_d_m)
            cand = (dist_m, part_id, wall, pos, axis, fixed_m, center_m)
            if best_win is None or cand[0] < best_win[0]:
                best_win = cand
        if best_win is None:
            warnings.append(f'{win_label}: false interior/invalid window drop kiya gaya.')
            continue
        _, owner_id, wall, pos, axis, fixed_m, center_m = best_win
        if _overlaps_existing_opening(axis, fixed_m, center_m, WINDOW_WIDTH_M, placed_openings):
            warnings.append(f'{win_label}: overlapping window drop kiya gaya.')
            continue
        placed_openings.append((axis, fixed_m, center_m, WINDOW_WIDTH_M))
        windows_packet.append({
            'room_id': owner_id,
            'wall': wall,
            'pos': pos,
        })

    # Enforce single entrance (southmost exterior door); convert extra exterior doors to windows if they fit.
    exterior_doors = [door for door in doors_packet if door.get('connects_to') is None]
    if exterior_doors:
        def _south_key(door: dict[str, Any]) -> tuple[float, float]:
            box = room_boxes[door['room_id']]
            wall, pos = door['wall'], door['pos']
            if wall == 'south':
                y_m = (box[1] + box[3]) * footprint_d_m
                x_m = (box[0] + pos * box[2]) * footprint_w_m
            elif wall == 'north':
                y_m = box[1] * footprint_d_m
                x_m = (box[0] + pos * box[2]) * footprint_w_m
            else:
                y_m = (box[1] + pos * box[3]) * footprint_d_m
                x_m = (box[0] if wall == 'west' else box[0] + box[2]) * footprint_w_m
            return (y_m, -abs(x_m - footprint_w_m / 2.0))

        chosen = max(exterior_doors, key=_south_key)
        chosen['entrance'] = True
        for extra in list(exterior_doors):
            if extra is chosen:
                continue
            doors_packet.remove(extra)
            box = room_boxes[extra['room_id']]
            win_pos = _clamp_opening_pos(box, extra['wall'], extra['pos'], WINDOW_WIDTH_M, footprint_w_m, footprint_d_m)
            if win_pos is not None:
                axis, fixed_m, center_m = _opening_world_pos(box, extra['wall'], win_pos, footprint_w_m, footprint_d_m)
                if not _overlaps_existing_opening(axis, fixed_m, center_m, WINDOW_WIDTH_M, placed_openings):
                    placed_openings.append((axis, fixed_m, center_m, WINDOW_WIDTH_M))
                    windows_packet.append({
                        'room_id': extra['room_id'],
                        'wall': extra['wall'],
                        'pos': win_pos,
                    })
                    warnings.append(f"Extra exterior door on {extra['room_id']} ({extra['wall']}) window mein convert kiya gaya.")

    if plan_total_text:
        footprint_warning = None
    else:
        plan_total_text = f'{scaled_width_ft:g} x {scaled_length_ft:g} ft'
        footprint_warning = 'Printed total footprint OCR mein nahi mila; Raster2Seq scaled drawing bounds use kiye gaye.'
        warnings.append(footprint_warning)

    units = detected_unit or 'unknown'
    if units == 'unknown' and re.search(r"\b(?:ft|feet|foot)\b|['’′]", plan_total_text, re.I):
        units = 'ft'
    plan = {
        'units': units if units in ('m', 'ft') else 'unknown',
        'total_size_text': plan_total_text,
        'has_scale_bar': bool(re.search(r'\bscale\b', all_text, re.I)),
        'style': 'clean_digital',
    }

    packet = {
        'plan': plan,
        'rooms': rooms_packet,
        'doors': doors_packet,
        'windows': windows_packet,
        'warnings': list(dict.fromkeys(warnings))[:100],
    }

    semantic_request = {
        'user_note': (note or '').strip()[:1000] or None,
        'plot': {'width_ft': plot_width_ft, 'length_ft': plot_length_ft},
        'plan_ocr_text': plan_lines[:20],
        'all_ocr_text': all_text[:2500],
        'rooms': semantic_rooms[:200],
        'connections': raster.get('connections', [])[:200] if isinstance(raster.get('connections'), list) else [],
    }
    return packet, semantic_request


def _cache_dir(cache_dir: Path | None) -> Path:
    return Path(cache_dir) if cache_dir is not None else CACHE_DIR


def _cache_key(model_name: str, semantic_request: dict[str, Any]) -> str:
    raw = json.dumps(
        {'model': model_name, 'prompt_version': 1, 'semantic': semantic_request},
        sort_keys=True,
        separators=(',', ':'),
        ensure_ascii=False,
    )
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()


def _read_cache(path: Path) -> dict[str, Any] | None:
    try:
        data = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def _write_cache(path: Path, payload: dict[str, Any]) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(payload, indent=2))
    except OSError:
        pass


def _retry_wait_seconds(exc: Exception) -> float:
    headers = getattr(getattr(exc, 'response', None), 'headers', None) or {}
    for key in ('retry-after', 'x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens'):
        raw = headers.get(key) if hasattr(headers, 'get') else None
        if raw is None:
            continue
        text = str(raw).strip().lower()
        match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*(s|m|h)?', text)
        if match:
            value = float(match.group(1))
            unit = match.group(2) or 's'
            seconds = value * (1 if unit == 's' else 60 if unit == 'm' else 3600)
            return min(max(seconds, 1.0), 24 * 3600.0)
    return 60.0


def _cooldown_until(cache_dir: Path) -> float:
    data = _read_cache(cache_dir / 'cooldown.json')
    until = _number(data.get('until')) if data else None
    return until or 0.0


def _set_cooldown(cache_dir: Path, seconds: float) -> float:
    until = time.time() + max(1.0, seconds)
    _write_cache(cache_dir / 'cooldown.json', {'until': until, 'created': time.time()})
    return until


def _max_completion_tokens() -> int:
    try:
        value = int(os.getenv('GROQ_FLOORPLAN_TEXT_MAX_COMPLETION_TOKENS', str(DEFAULT_MAX_COMPLETION)))
        return value if 500 <= value <= 6000 else DEFAULT_MAX_COMPLETION
    except (TypeError, ValueError):
        return DEFAULT_MAX_COMPLETION


def assign_semantics(
    semantic_request: dict[str, Any],
    api_key: str | None = None,
    model_name: str | None = None,
    client: Any = None,
    cache_dir: Path | None = None,
    debug_dir: Path | None = None,
) -> dict[str, Any]:
    """One text-only Groq call with cache, cooldown and local fallback metadata."""
    model_name = model_name or os.getenv('GROQ_FLOORPLAN_TEXT_MODEL') or os.getenv('GROQ_MODEL', DEFAULT_MODEL)
    directory = _cache_dir(cache_dir)
    key = _cache_key(model_name, semantic_request)
    cache_path = directory / f'{key}.json'

    debug_payload: dict[str, Any] = {'model': model_name, 'request': semantic_request}
    if debug_dir is not None:
        try:
            debug_dir.mkdir(parents=True, exist_ok=True)
            (debug_dir / 'floorplan-semantic-request.json').write_text(json.dumps(debug_payload, indent=2))
        except OSError:
            pass

    cached = _read_cache(cache_path)
    if cached and isinstance(cached.get('result'), dict):
        return {'result': cached['result'], 'source': 'cache', 'warning': None}

    cooldown = _cooldown_until(directory)
    now = time.time()
    if cooldown > now:
        wait = cooldown - now
        return {
            'result': None,
            'source': 'cooldown',
            'warning': f'Groq cooldown chal raha hai (~{math.ceil(wait)}s); local OCR labels use kiye gaye.',
        }

    if client is None:
        if not api_key:
            return {
                'result': None,
                'source': 'local',
                'warning': 'GROQ_API_KEY missing; local OCR labels use kiye gaye.',
            }
        try:
            from groq import Groq
            client = Groq(api_key=api_key, timeout=60, max_retries=0)
        except Exception as exc:
            return {
                'result': None,
                'source': 'local',
                'warning': f'Groq client unavailable ({type(exc).__name__}); local OCR labels use kiye gaye.',
            }

    max_completion = _max_completion_tokens()
    messages = [
        {'role': 'system', 'content': FLOORPLAN_SEMANTIC_PROMPT},
        {'role': 'user', 'content': json.dumps(semantic_request, ensure_ascii=False, separators=(',', ':'))},
    ]
    request_kwargs: dict[str, Any] = {
        'model': model_name,
        'messages': messages,
        'temperature': 0.1,
        'max_completion_tokens': max_completion,
        'response_format': {'type': 'json_object'},
    }
    if 'gpt-oss' in model_name.lower():
        request_kwargs['reasoning_effort'] = 'low'

    try:
        response = client.chat.completions.create(**request_kwargs)
    except Exception as exc:
        name = type(exc).__name__
        if name == 'RateLimitError' or 'rate limit' in str(exc).lower() or '429' in str(exc):
            wait = _retry_wait_seconds(exc)
            until = _set_cooldown(directory, wait)
            warning = f'Groq rate limit; local OCR labels use kiye gaye (~{math.ceil(wait)}s cooldown).'
            result = {'result': None, 'source': 'rate_limit', 'warning': warning, 'cooldown_until': until}
        else:
            result = {
                'result': None,
                'source': 'error',
                'warning': f'Groq semantic call failed ({name}); local OCR labels use kiye gaye.',
            }
        if debug_dir is not None:
            try:
                (debug_dir / 'floorplan-semantic-result.json').write_text(json.dumps(result, indent=2))
            except OSError:
                pass
        return result

    choice = response.choices[0]
    if getattr(choice, 'finish_reason', None) != 'stop':
        result = {
            'result': None,
            'source': 'error',
            'warning': 'Groq semantic response complete nahi thi; local OCR labels use kiye gaye.',
        }
    else:
        try:
            raw = parse_json_content(getattr(choice.message, 'content', ''))
            if not isinstance(raw, dict):
                raise ValueError('not object')
            result = {'result': raw, 'source': 'groq', 'warning': None}
            _write_cache(cache_path, {'result': raw, 'model': model_name, 'created': time.time()})
        except Exception as exc:
            result = {
                'result': None,
                'source': 'error',
                'warning': f'Groq semantic JSON valid nahi tha ({type(exc).__name__}); local OCR labels use kiye gaye.',
            }
    if debug_dir is not None:
        try:
            (debug_dir / 'floorplan-semantic-result.json').write_text(json.dumps(result, indent=2))
        except OSError:
            pass
    return result


def _merge_semantics(packet: dict[str, Any], result: dict[str, Any] | None) -> dict[str, Any]:
    merged = copy.deepcopy(packet)
    if not isinstance(result, dict):
        return merged
    rooms_by_id = {room['id']: room for room in merged['rooms']}
    raw_rooms = result.get('rooms') if isinstance(result.get('rooms'), list) else []
    for item in raw_rooms:
        if not isinstance(item, dict):
            continue
        room = rooms_by_id.get(str(item.get('id')))
        if not room:
            continue
        name = item.get('name')
        if isinstance(name, str) and name.strip():
            cleaned_name = name.strip()[:120]
            if cleaned_name.lower() == 'unlabeled room' and room.get('name') and room['name'].lower() != 'unlabeled room':
                pass
            else:
                room['name'] = cleaned_name
        raw_type = item.get('type')
        if isinstance(raw_type, str):
            value = raw_type.strip().lower()
            if value not in ROOM_TYPES:
                mapped = _type_from_label(value)
                value = mapped if mapped != 'other' else room['type']
            if value in ROOM_TYPES:
                if value == 'other' and room.get('type') and room['type'] != 'other' and str(name or '').strip().lower() == 'unlabeled room':
                    pass
                else:
                    room['type'] = value
        raw_size = item.get('written_size')
        if isinstance(raw_size, dict):
            width = _number(raw_size.get('width'))
            depth = _number(raw_size.get('depth'))
            unit = _map_unit(raw_size.get('unit'))
            if width is not None and depth is not None and unit:
                size = _written_size(width, depth, unit)
                if size:
                    room['written_size'] = size
        confidence = _number(item.get('confidence'))
        if confidence is not None:
            room['confidence'] = round(_clamp(confidence, 0.0, 1.0), 2)

    plan = result.get('plan') if isinstance(result.get('plan'), dict) else {}
    units = _map_unit(plan.get('units'))
    if units:
        merged['plan']['units'] = units
    elif isinstance(plan.get('units'), str) and plan['units'].strip().lower() == 'unknown':
        merged['plan']['units'] = 'unknown'
    total = plan.get('total_size_text')
    if isinstance(total, str) and total.strip():
        candidate_total = total.strip()[:300]
        if _is_plausible_footprint_text(candidate_total, merged['plan'].get('units') if merged['plan'].get('units') in ('m', 'ft') else None):
            merged['plan']['total_size_text'] = candidate_total
    scale_bar = plan.get('has_scale_bar')
    if isinstance(scale_bar, bool):
        merged['plan']['has_scale_bar'] = scale_bar
    else:
        scale_text = plan.get('has_scale_bar')
        if isinstance(scale_text, str) and scale_text.strip().lower() in ('true', 'false'):
            merged['plan']['has_scale_bar'] = scale_text.strip().lower() == 'true'

    warnings = merged.get('warnings') if isinstance(merged.get('warnings'), list) else []
    raw_warnings = result.get('warnings') if isinstance(result.get('warnings'), list) else []
    for warning in raw_warnings[:20]:
        if isinstance(warning, str) and warning.strip():
            text = warning.strip()[:500]
            if text not in warnings:
                warnings.append(text)
    merged['warnings'] = warnings[:100]
    return merged


def _validate_packet(packet: dict[str, Any]) -> FloorPlanAnalysis:
    return FloorPlanAnalysis.model_validate(packet)


def analyze_raster_floorplan(
    raster: dict[str, Any],
    note: str | None = None,
    api_key: str | None = None,
    model_name: str | None = None,
    client: Any = None,
    cache_dir: Path | None = None,
    debug_dir: Path | None = None,
) -> FloorPlanAnalysis:
    """Build the complete floor-plan packet using Raster2Seq geometry, OCR and one text Groq call."""
    local_packet, semantic_request = build_local_raster_packet(raster, note=note)
    local_analysis = _validate_packet(local_packet)

    api_key = api_key if api_key is not None else os.getenv('GROQ_API_KEY')
    semantics = assign_semantics(
        semantic_request,
        api_key=api_key,
        model_name=model_name,
        client=client,
        cache_dir=cache_dir,
        debug_dir=debug_dir,
    )
    merged = _merge_semantics(local_packet, semantics.get('result'))
    warning = semantics.get('warning')
    if warning:
        warnings = merged.get('warnings') if isinstance(merged.get('warnings'), list) else []
        if warning not in warnings:
            warnings.append(warning)
        merged['warnings'] = warnings[:100]
    try:
        return _validate_packet(merged)
    except ValidationError:
        warnings = list(local_analysis.warnings)
        if warning and warning not in warnings:
            warnings.append(warning)
        fallback_warning = 'Groq semantic fields valid nahi the; local OCR result use kiya gaya.'
        if fallback_warning not in warnings:
            warnings.append(fallback_warning)
        local_packet['warnings'] = warnings[:100]
        return _validate_packet(local_packet)
