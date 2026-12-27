"""Raster2Seq Docker runner + Geometry Normalization Processor.

Pipeline:
  1. (Optional) Save uploaded image to `raster2seq-docker/input/image.png` and
     run `docker compose up --abort-on-container-exit`, streaming live logs to stdout.
  2. Read `raster2seq-docker/output/cubicasa5k/jsons/image.json`.
  3. Normalize coordinates (deduplicate, snap skewed edges, close polygons).
  4. Scale pixel bounds to real-world plot dimensions (feet & metres).
  5. Classify spaces (room vs circulation heuristic) and build door connectivity graph.
  6. Return clean Architectural House JSON ready for 2D / 3D / BOQ pipelines.
"""
from __future__ import annotations

import base64
import json
import math
import shutil
import subprocess
from pathlib import Path
from typing import Any
from PIL import Image

WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
DOCKER_DIR = WORKSPACE_ROOT / 'raster2seq-docker'
INPUT_IMAGE = DOCKER_DIR / 'input' / 'image.png'
OUTPUT_JSON = DOCKER_DIR / 'output' / 'cubicasa5k' / 'jsons' / 'image.json'
OCR_JSON = DOCKER_DIR / 'output' / 'cubicasa5k' / 'jsons' / 'ocr.json'
DEFAULT_CANVAS = 256

FT_TO_M = 0.3048


def _log(msg: str) -> None:
    print(f'[Raster2Seq] {msg}', flush=True)


def save_data_url_image(data_url: str, target: Path = INPUT_IMAGE) -> Path:
    """Decode a base64 data URL (or raw base64 PNG/JPG) and write it to target."""
    if not isinstance(data_url, str) or not data_url.strip():
        raise ValueError('Image data is empty.')
    raw = data_url.strip()
    if ',' in raw and raw.startswith('data:'):
        raw = raw.split(',', 1)[1]
    content = base64.b64decode(raw)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    _log(f'Saved input image ({len(content):,} bytes) -> {target}')
    return target


def run_raster2seq_docker(timeout_s: int = 300) -> Path:
    """Run raster2seq-docker container and stream all output live to terminal."""
    if not shutil.which('docker'):
        raise RuntimeError('Docker CLI not found. Install Docker or set use_docker=false to process existing image.json.')
    if not (DOCKER_DIR / 'docker-compose.yml').exists():
        raise RuntimeError(f'Missing docker-compose.yml in {DOCKER_DIR}')

    _log(f'Starting Docker inference in {DOCKER_DIR} …')
    cmd = ['docker', 'compose', 'up', '--abort-on-container-exit']
    proc = subprocess.Popen(
        cmd,
        cwd=str(DOCKER_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    assert proc.stdout is not None
    try:
        for line in proc.stdout:
            print(f'[Raster2Seq][docker] {line.rstrip()}', flush=True)
        code = proc.wait(timeout=timeout_s)
    except subprocess.TimeoutExpired:
        proc.kill()
        raise RuntimeError(f'Raster2Seq Docker timed out after {timeout_s}s.')

    if code != 0:
        raise RuntimeError(f'Raster2Seq Docker exited with code {code}. Check logs above.')
    if not OUTPUT_JSON.exists():
        raise RuntimeError(f'Docker finished, but expected output not found: {OUTPUT_JSON}')
    _log(f'Docker inference complete -> {OUTPUT_JSON}')
    return OUTPUT_JSON


def run_ocr_docker(image_path: Path = INPUT_IMAGE, timeout_s: int = 90) -> Path:
    """Run Tesseract OCR inside the Raster2Seq container and return the host OCR JSON path."""
    if not shutil.which('docker'):
        raise RuntimeError('Docker CLI not found for OCR extraction.')
    if not (DOCKER_DIR / 'docker-compose.yml').exists():
        raise RuntimeError(f'Missing docker-compose.yml in {DOCKER_DIR}')
    if not image_path.exists():
        raise FileNotFoundError(f'OCR input image not found: {image_path}')
    try:
        OCR_JSON.unlink()
    except FileNotFoundError:
        pass
    except OSError as exc:
        _log(f'OCR output cleanup warning: {exc}')
    cmd = [
        'docker', 'compose', 'run', '--rm', '-T', '--no-deps',
        '--entrypoint', 'python', 'raster2seq', '/app/ocr_extract.py',
        '--image', f'/app/Raster2Seq/data/custom_test/{image_path.name}',
        '--out', '/app/Raster2Seq/pred_outputs/custom_cpu/cubicasa5k/jsons/ocr.json',
    ]
    proc = subprocess.run(
        cmd,
        cwd=str(DOCKER_DIR),
        capture_output=True,
        text=True,
        timeout=timeout_s,
    )
    for line in (proc.stdout or '').splitlines():
        print(f'[Raster2Seq][ocr] {line}', flush=True)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or '').strip()[-1000:]
        raise RuntimeError(f'Tesseract OCR failed with code {proc.returncode}: {detail}')
    if not OCR_JSON.exists():
        raise RuntimeError(f'OCR finished, but expected output not found: {OCR_JSON}')
    _log(f'OCR complete -> {OCR_JSON}')
    return OCR_JSON


def load_ocr_json(path: Path = OCR_JSON) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        payload = json.loads(path.read_text())
        return payload if isinstance(payload, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def _image_size(path: Path) -> tuple[int, int] | None:
    try:
        with Image.open(path) as image:
            width, height = image.size
        return int(width), int(height)
    except (OSError, ValueError):
        return None


def _canvas_size(json_path: Path) -> tuple[int, int]:
    preview = json_path.parent.parent / 'image.png'
    size = _image_size(preview)
    return size or (DEFAULT_CANVAS, DEFAULT_CANVAS)


def _dedupe_polygon(points: list[list[float]], tol: float = 0.5) -> list[list[float]]:
    out: list[list[float]] = []
    for p in points:
        if len(p) < 2:
            continue
        x, y = float(p[0]), float(p[1])
        if not out or math.hypot(x - out[-1][0], y - out[-1][1]) > tol:
            out.append([x, y])
    if len(out) > 2 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) <= tol:
        out.pop()
    return out


def _snap_orthogonal(points: list[list[float]], snap_deg: float = 8.0) -> list[list[float]]:
    """Snap near-horizontal and near-vertical edges to exact 90-degree alignment."""
    if len(points) < 2:
        return points
    snapped = [list(p) for p in points]
    for i in range(1, len(snapped)):
        px, py = snapped[i - 1]
        cx, cy = snapped[i]
        dx, dy = cx - px, cy - py
        length = math.hypot(dx, dy)
        if length < 1e-6:
            continue
        angle = abs(math.degrees(math.atan2(dy, dx)))
        if angle < snap_deg or angle > (180.0 - snap_deg):
            snapped[i][1] = py
        elif abs(angle - 90.0) < snap_deg:
            snapped[i][0] = px
    return snapped


def _bbox(points: list[list[float]]) -> tuple[float, float, float, float]:
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)


def _point_to_bbox_dist(px: float, py: float, b: tuple[float, float, float, float]) -> float:
    x1, y1, x2, y2 = b
    cx = max(x1, min(x2, px))
    cy = max(y1, min(y2, py))
    return math.hypot(px - cx, py - cy)


def process_image_json(
    json_path: Path = OUTPUT_JSON,
    plot_width_ft: float = 33.0,
    plot_length_ft: float = 40.0,
    image_size: tuple[int, int] | None = None,
    ocr: dict[str, Any] | None = None,
    canvas_size: tuple[int, int] | None = None,
) -> dict[str, Any]:
    """Normalize, scale, classify, and build door connectivity graph from image.json."""
    if not json_path.exists():
        raise FileNotFoundError(f'Raster2Seq output JSON not found: {json_path}')

    raw = json.loads(json_path.read_text())
    canvas_w, canvas_h = canvas_size or _canvas_size(json_path)
    if image_size is None and INPUT_IMAGE.exists():
        image_size = _image_size(INPUT_IMAGE)
    _log(f'Loaded {len(raw)} vector elements from {json_path.name}')

    raw_rooms = [d for d in raw if d.get('category_id') in (4, 8)]
    raw_doors = [d for d in raw if d.get('category_id') == 10]
    raw_windows = [d for d in raw if d.get('category_id') == 9]
    raw_walls = [d for d in raw if d.get('category_id') == 0]

    all_pts = [p for r in raw_rooms for p in r.get('segmentation', [])]
    if not all_pts:
        raise ValueError('No room polygons found in image.json.')

    minx, miny, maxx, maxy = _bbox(all_pts)
    width_px = max(1.0, maxx - minx)
    height_px = max(1.0, maxy - miny)
    sx = plot_width_ft / width_px
    sy = plot_length_ft / height_px
    # Uniform scale preserves true room aspect ratio.
    s_uni = (sx + sy) / 2.0

    _log(f'Pixel bounds: {width_px:.1f} × {height_px:.1f} px | Sx={sx:.4f}, Sy={sy:.4f} ft/px (uniform={s_uni:.4f})')

    def to_ft(pt: list[float]) -> list[float]:
        return [round((pt[0] - minx) * s_uni, 2), round((pt[1] - miny) * s_uni, 2)]

    def to_m(pt: list[float]) -> list[float]:
        return [round((pt[0] - minx) * s_uni * FT_TO_M, 3), round((pt[1] - miny) * s_uni * FT_TO_M, 3)]

    rooms = []
    for idx, r in enumerate(raw_rooms, start=1):
        poly_px = _snap_orthogonal(_dedupe_polygon(r.get('segmentation', [])))
        bx1, by1, bx2, by2 = _bbox(poly_px)
        w_ft = round((bx2 - bx1) * s_uni, 2)
        h_ft = round((by2 - by1) * s_uni, 2)
        area_sqft = round(w_ft * h_ft, 1)
        is_special = r.get('category_id') == 4
        role = 'service_candidate' if is_special else 'circulation_candidate' if area_sqft > 280 or (len(poly_px) > 6) else 'room_candidate'
        rid = f'R{idx:02d}'
        rooms.append(dict(
            id=rid,
            source_id=r.get('id'),
            category_id=r.get('category_id'),
            role=role,
            name=None,
            width_px=round(bx2 - bx1, 1),
            height_px=round(by2 - by1, 1),
            width_ft=w_ft,
            length_ft=h_ft,
            width_m=round(w_ft * FT_TO_M, 3),
            length_m=round(h_ft * FT_TO_M, 3),
            area_sqft=area_sqft,
            area_m2=round(area_sqft * (FT_TO_M ** 2), 2),
            bbox_px=[round(bx1, 1), round(by1, 1), round(bx2, 1), round(by2, 1)],
            polygon_px=[[round(float(x), 2), round(float(y), 2)] for x, y in poly_px],
            polygon_ft=[to_ft(p) for p in poly_px],
            polygon_m=[to_m(p) for p in poly_px],
            doors=[],
            windows=[],
        ))

    # Associate doors with up to 2 nearest spaces -> connectivity graph.
    connections = []
    doors = []
    for idx, d in enumerate(raw_doors, start=1):
        seg = d.get('segmentation', [])
        if not seg:
            continue
        mx = sum(p[0] for p in seg) / len(seg)
        my = sum(p[1] for p in seg) / len(seg)
        dists = sorted(
            ((_point_to_bbox_dist(mx, my, tuple(r['bbox_px'])), r) for r in rooms),
            key=lambda item: item[0],
        )
        near = [r for dist, r in dists[:2] if dist <= 8.0]
        did = f'D{idx:02d}'
        doors.append(dict(
            id=did,
            center_px=[round(mx, 1), round(my, 1)],
            segment_px=[[round(float(x), 2), round(float(y), 2)] for x, y in seg],
            center_ft=to_ft([mx, my]),
            center_m=to_m([mx, my]),
            rooms=[r['id'] for r in near],
        ))
        for r in near:
            r['doors'].append(did)
        if len(near) == 2:
            connections.append({'from': near[0]['id'], 'to': near[1]['id'], 'via': did})

    # Associate windows with nearest room.
    windows = []
    for idx, w in enumerate(raw_windows, start=1):
        seg = w.get('segmentation', [])
        if not seg:
            continue
        mx = sum(p[0] for p in seg) / len(seg)
        my = sum(p[1] for p in seg) / len(seg)
        best_dist, best_room = min(
            ((_point_to_bbox_dist(mx, my, tuple(r['bbox_px'])), r) for r in rooms),
            key=lambda item: item[0],
        )
        wid = f'W{idx:02d}'
        owner = best_room['id'] if best_dist <= 10.0 else None
        windows.append(dict(
            id=wid,
            center_px=[round(mx, 1), round(my, 1)],
            segment_px=[[round(float(x), 2), round(float(y), 2)] for x, y in seg],
            center_ft=to_ft([mx, my]),
            center_m=to_m([mx, my]),
            room_id=owner,
        ))
        if owner:
            best_room['windows'].append(wid)

    _log(
        f'Normalized: {len(rooms)} spaces | {len(doors)} doors | '
        f'{len(windows)} windows | {len(connections)} room-to-room connections | '
        f'{len(raw_walls)} outer boundary segments'
    )
    for r in rooms:
        _log(f"  - {r['id']} ({r['role']}): {r['width_ft']:.1f}×{r['length_ft']:.1f} ft ({r['area_sqft']:.1f} sqft) | doors={len(r['doors'])} windows={len(r['windows'])}")

    return dict(
        project=dict(
            plot_width_ft=plot_width_ft,
            plot_length_ft=plot_length_ft,
            plot_width_m=round(plot_width_ft * FT_TO_M, 3),
            plot_length_m=round(plot_length_ft * FT_TO_M, 3),
            pixel_bounds=dict(width_px=round(width_px, 1), height_px=round(height_px, 1)),
            scale_ft_per_px=dict(sx=round(sx, 5), sy=round(sy, 5), uniform=round(s_uni, 5)),
            floors=1,
            raster_canvas=dict(width_px=canvas_w, height_px=canvas_h),
            pixel_origin_px=[round(minx, 3), round(miny, 3)],
            source_image=dict(width_px=image_size[0], height_px=image_size[1]) if image_size else None,
        ),
        rooms=rooms,
        doors=doors,
        windows=windows,
        connections=connections,
        ocr=ocr or dict(engine='unavailable', words=[], lines=[], text=''),
        warnings=[
            'Room names are unassigned (null) — confirm room labels before building 3D/BOQ.',
            'Scaling assumes detected outer bounds match the requested plot size.',
        ],
    )


def run_pipeline(
    image_data_url: str | None = None,
    plot_width_ft: float = 33.0,
    plot_length_ft: float = 40.0,
    use_docker: bool = False,
) -> dict[str, Any]:
    """End-to-end entry point for UI/API calls with live terminal logging."""
    _log(f'Pipeline start | use_docker={use_docker} | plot={plot_width_ft}×{plot_length_ft} ft')
    if image_data_url:
        save_data_url_image(image_data_url)
    if use_docker:
        json_path = run_raster2seq_docker()
    else:
        json_path = OUTPUT_JSON
        _log(f'Using existing output JSON (use_docker=false): {json_path}')
    ocr = None
    if INPUT_IMAGE.exists():
        try:
            run_ocr_docker(INPUT_IMAGE)
            ocr = load_ocr_json()
        except Exception as exc:
            _log(f'OCR skipped: {exc}')
            ocr = None
    image_size = _image_size(INPUT_IMAGE) if INPUT_IMAGE.exists() else None
    result = process_image_json(
        json_path,
        plot_width_ft=plot_width_ft,
        plot_length_ft=plot_length_ft,
        image_size=image_size,
        ocr=ocr,
        canvas_size=_canvas_size(json_path),
    )
    _log('Pipeline complete.')
    return result
