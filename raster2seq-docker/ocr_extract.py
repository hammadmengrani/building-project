"""Extract normalized OCR words/lines from a floor-plan image inside the Raster2Seq image."""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from PIL import Image, ImageOps
import pytesseract
from pytesseract import Output

MIN_CONF = 12.0
MAX_WORDS = 1200
MAX_LINES = 320
MIN_LINE_CONF = 25.0


def _clean_text(text: str) -> str:
    return re.sub(r'\s+', ' ', str(text or '')).strip()


def _normalized_key(text: str) -> str:
    return re.sub(r'[^a-z0-9]+', ' ', text.lower()).strip()


def _overlap_ratio(a: list[float], b: list[float]) -> float:
    x0 = max(a[0], b[0])
    y0 = max(a[1], b[1])
    x1 = min(a[2], b[2])
    y1 = min(a[3], b[3])
    if x1 <= x0 or y1 <= y0:
        return 0.0
    intersection = (x1 - x0) * (y1 - y0)
    area = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return intersection / area if area > 0 else 0.0


def _collect_pass(
    image: Image.Image,
    scale: int,
    origin: tuple[float, float],
    source_size: tuple[int, int],
    psm: int,
    source: str,
    min_conf: float,
) -> tuple[list[dict], list[dict]]:
    original_width, original_height = source_size
    data = pytesseract.image_to_data(
        image,
        output_type=Output.DICT,
        config=f'--psm {psm}',
    )
    words: list[dict] = []
    line_groups: dict[tuple[int, int, int], list[dict]] = {}
    count = len(data.get('text', []))
    for index in range(count):
        text = _clean_text(data['text'][index])
        if not text:
            continue
        try:
            confidence = float(data['conf'][index])
        except (TypeError, ValueError):
            confidence = -1.0
        if confidence < MIN_CONF:
            continue
        left = (origin[0] + float(data['left'][index])) / (original_width * scale)
        top = (origin[1] + float(data['top'][index])) / (original_height * scale)
        word_width = float(data['width'][index]) / (original_width * scale)
        word_height = float(data['height'][index]) / (original_height * scale)
        x0 = max(0.0, min(1.0, left))
        y0 = max(0.0, min(1.0, top))
        x1 = max(0.0, min(1.0, left + word_width))
        y1 = max(0.0, min(1.0, top + word_height))
        if x1 <= x0 or y1 <= y0:
            continue
        word = {
            'text': text[:120],
            'conf': round(confidence, 1),
            'box': [round(x0, 5), round(y0, 5), round(x1, 5), round(y1, 5)],
        }
        words.append(word)
        key = (
            int(data['block_num'][index]),
            int(data['par_num'][index]),
            int(data['line_num'][index]),
        )
        line_groups.setdefault(key, []).append(word)

    lines = []
    for key in sorted(line_groups):
        group = sorted(line_groups[key], key=lambda item: (item['box'][0], item['box'][1]))
        text = _clean_text(' '.join(item['text'] for item in group))
        if not text or not re.search(r'[A-Za-z0-9]', text):
            continue
        x0 = min(item['box'][0] for item in group)
        y0 = min(item['box'][1] for item in group)
        x1 = max(item['box'][2] for item in group)
        y1 = max(item['box'][3] for item in group)
        confidence = round(sum(item['conf'] for item in group) / len(group), 1)
        if confidence < min_conf:
            continue
        lines.append({
            'text': text[:300],
            'conf': confidence,
            'box': [round(x0, 5), round(y0, 5), round(x1, 5), round(y1, 5)],
            'source': source,
        })
    return words, lines


def _merge_lines(candidates: list[dict]) -> list[dict]:
    merged: list[dict] = []
    for line in sorted(candidates, key=lambda item: (-item['conf'], item['box'][1], item['box'][0])):
        key = _normalized_key(line['text'])
        duplicate = False
        for existing in merged:
            if _normalized_key(existing['text']) == key and _overlap_ratio(existing['box'], line['box']) >= 0.35:
                duplicate = True
                break
        if not duplicate:
            merged.append(line)
    merged.sort(key=lambda item: (round(item['box'][1], 3), item['box'][0]))
    return merged[:MAX_LINES]


def _merge_words(candidates: list[dict]) -> list[dict]:
    merged: list[dict] = []
    for word in sorted(candidates, key=lambda item: (-item['conf'], item['box'][1], item['box'][0])):
        key = word['text'].lower()
        duplicate = False
        for existing in merged:
            if existing['text'].lower() == key and _overlap_ratio(existing['box'], word['box']) >= 0.5:
                duplicate = True
                break
        if not duplicate:
            merged.append(word)
    return merged[:MAX_WORDS]


def _preprocess(base: Image.Image, scale: int, mode: str) -> Image.Image:
    if mode == 'gray':
        image = ImageOps.autocontrast(base)
    else:
        image = base.point(lambda pixel: 0 if pixel < 220 else 255)
    if scale > 1:
        image = image.resize((base.width * scale, base.height * scale), Image.Resampling.LANCZOS)
    return image


def _iter_tiles(width: int, height: int, cols: int = 2, rows: int = 3, overlap: float = 0.16):
    x_step = width / cols
    y_step = height / rows
    x_overlap = width * overlap
    y_overlap = height * overlap
    for row in range(rows):
        for col in range(cols):
            left = max(0, int(col * x_step - x_overlap / 2))
            top = max(0, int(row * y_step - y_overlap / 2))
            right = min(width, int((col + 1) * x_step + x_overlap / 2))
            bottom = min(height, int((row + 1) * y_step + y_overlap / 2))
            if right - left >= 40 and bottom - top >= 40:
                yield col, row, (left, top, right, bottom)


def extract_ocr(image_path: Path, out_path: Path) -> dict:
    original = Image.open(image_path).convert('RGB')
    width, height = original.size
    scale = 2 if max(width, height) < 1600 else 1
    base_gray = ImageOps.grayscale(original)
    base_gray = ImageOps.autocontrast(base_gray)

    all_words: list[dict] = []
    all_lines: list[dict] = []

    full_gray = base_gray.resize((width * scale, height * scale), Image.Resampling.LANCZOS) if scale > 1 else base_gray
    for psm, source in ((11, 'full-gray-11'), (6, 'full-gray-6')):
        words, lines = _collect_pass(full_gray, scale, (0, 0), (width, height), psm, source, MIN_LINE_CONF)
        all_words.extend(words)
        all_lines.extend(lines)

    binary_full = _preprocess(base_gray, scale, 'binary')
    for psm, source in ((11, 'full-binary-11'), (6, 'full-binary-6')):
        words, lines = _collect_pass(binary_full, scale, (0, 0), (width, height), psm, source, MIN_LINE_CONF)
        all_words.extend(words)
        all_lines.extend(lines)

    for col, row, tile_box in _iter_tiles(width, height):
        tile = base_gray.crop(tile_box)
        tile_scaled = _preprocess(tile, scale, 'binary')
        origin = (tile_box[0] * scale, tile_box[1] * scale)
        words, lines = _collect_pass(
            tile_scaled,
            scale,
            origin,
            (width, height),
            11,
            f'tile-{col}-{row}-11',
            MIN_LINE_CONF - 5.0,
        )
        all_words.extend(words)
        all_lines.extend(lines)

    all_lines = [
        line for line in all_lines
        if line['box'][2] - line['box'][0] <= 0.45
        and line['box'][3] - line['box'][1] <= 0.08
    ]
    seed_lines = _merge_lines(all_lines)
    room_word_re = re.compile(
        r'\b(?:BED\s*ROOM|BATH\s*ROOM|LOUNGE|KITCHEN|DRAWING|STORE|DINING|OFFICE|GARAGE|HALL|ROOM)\b',
        re.IGNORECASE,
    )
    seen_crops: set[tuple[int, int, int, int]] = set()
    for line in seed_lines:
        if line['conf'] < 75 or not room_word_re.search(line['text']):
            continue
        x0, y0, x1, y1 = line['box']
        crop = (
            max(0, int((x0 - 0.05) * width)),
            max(0, int((y0 - 0.025) * height)),
            min(width, int((x1 + 0.05) * width)),
            min(height, int((y1 + 0.085) * height)),
        )
        if crop[2] - crop[0] < 60 or crop[3] - crop[1] < 40 or crop in seen_crops:
            continue
        seen_crops.add(crop)
        local = base_gray.crop(crop)
        local_scale = 3
        for mode, psm in (('gray', 6), ('binary', 11)):
            local_image = _preprocess(local, local_scale, mode)
            words, lines = _collect_pass(
                local_image,
                local_scale,
                (crop[0] * local_scale, crop[1] * local_scale),
                (width, height),
                psm,
                f'label-{psm}-{mode}',
                MIN_LINE_CONF - 10.0,
            )
            all_words.extend(words)
            all_lines.extend(
                item for item in lines
                if item['box'][2] - item['box'][0] <= 0.45
                and item['box'][3] - item['box'][1] <= 0.08
            )

    lines = _merge_lines(all_lines)
    words = _merge_words(all_words)
    payload = {
        'engine': 'tesseract',
        'image': {'width': width, 'height': height},
        'scale': scale,
        'words': words,
        'lines': lines,
        'text': '\n'.join(item['text'] for item in lines),
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2))
    return payload


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', required=True)
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    payload = extract_ocr(Path(args.image), Path(args.out))
    print(
        f"[OCR] {len(payload['words'])} words | {len(payload['lines'])} lines -> {args.out}",
        flush=True,
    )


if __name__ == '__main__':
    main()
