"""Image-only Qwen pipeline: one 2D floor-plan image -> validated layout JSON."""
import base64
import binascii
from io import BytesIO
import json
import math
import os
import re
from typing import Literal
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

FLOORPLAN_MODEL = 'qwen/qwen3.8-27b'
MAX_IMAGE_BYTES = 6_000_000
MAX_IMAGE_DATA_URL = 8_500_000
MAX_IMAGE_SIDE = 12000
DEFAULT_MAX_COMPLETION_TOKENS = 6000
MAX_COMPLETION_TOKENS_CAP = 16000
ROOM_TYPES = {'living', 'bedroom', 'kitchen', 'bathroom', 'dining', 'corridor', 'storage', 'garage', 'balcony', 'stairs', 'office', 'other'}
WALLS = {'north', 'south', 'east', 'west'}
STYLES = {'clean_digital', 'hand_drawn', 'photo_of_paper', 'other'}

FLOORPLAN_PROMPT = """You are a floor plan analyzer for a 3D house-design app. You receive ONE image of a 2D architectural floor plan. Return ONE valid JSON object and nothing else (no markdown fences, no explanation, no commentary).

COORDINATES
1. Coordinates are normalized to the image: 0 to 1. Origin is the TOP-LEFT corner, x goes right, y goes down. Compass: north = top of image, south = bottom, east = right, west = left.
2. Estimate coordinates as fractions of the image width and height. NEVER return pixel coordinates. Round numbers to at most 3 decimal places.
3. For every room give a rectangular box [x, y, w, h] = top-left x, top-left y, width, height, tightly covering that room's floor area. Respect 0 <= x <= 1, 0 <= y <= 1, 0 < w <= 1, 0 < h <= 1, x + w <= 1 and y + h <= 1.
4. If a room is L-shaped or irregular, use its overall rectangular bounding box and add a warning.

ROOMS
5. Read ONLY what is written or drawn. If room names or dimensions are printed, copy them exactly. NEVER invent or estimate printed dimensions. If something is unreadable or missing, use null where allowed.
6. Do not merge rooms. Do not skip small rooms (bathroom, store, stairs, balcony, corridor, lobby, etc.).
7. Use unique ids "r1", "r2", ... in reading order. Every door/window room_id and connects_to must match one of these room ids.
8. type must be one of: "living", "bedroom", "kitchen", "bathroom", "dining", "corridor", "storage", "garage", "balcony", "stairs", "office", "other". Use "other" for any room label not in this list, and keep the readable label in name.
9. name must be copied from the plan when readable. If no room label is visible, use "Unlabeled room" and add a warning.
10. confidence is your honest certainty (0 to 1) for that room's name, type, and box. Use a low value if the plan is blurry, hand-drawn, cropped, or unclear.
11. written_size: {"width": number, "depth": number, "unit": "m" | "ft"} or null. width is the horizontal (x-axis) dimension and depth is the vertical (y-axis) dimension, exactly as printed. Only include written_size when both numbers and the unit (m or ft) are clearly readable; otherwise use null and add a warning. Do not guess units or convert between m and ft.

DOORS AND WINDOWS
12. Doors are gaps, door swings/arcs, or labeled door openings in walls. Windows are thin double-line openings or labeled windows, mostly in outer walls.
13. Record each opening ONCE. For each door/window set:
- room_id: one room that owns the wall containing the opening;
- wall: that room's wall containing the opening ("north", "south", "east" or "west");
- pos: position along that wall from 0 to 1, using the opening's center. For north/south walls: 0 = west end (left), 1 = east end (right). For east/west walls: 0 = north end (top), 1 = south end (bottom);
- connects_to (doors only): the other room's id if the opening connects two rooms; otherwise null (exterior or unknown).
14. If you cannot confidently identify the room or wall for an opening, skip it and add a warning. Do not invent doors or windows that are not visible.

PLAN AND WARNINGS
15. plan.units: the drawing's dimension unit ("m" or "ft") if clear, otherwise "unknown".
16. plan.total_size_text: copy any printed overall plot/building size text exactly, otherwise null.
17. plan.has_scale_bar: true only if a scale bar is visible.
18. plan.style: classify the image as "clean_digital", "hand_drawn", "photo_of_paper", or "other".
19. If the image is not a readable 2D floor plan (for example a photo, 3D render, notes, or unrelated diagram), return empty arrays for rooms/doors/windows and explain in warnings.
20. If multiple floor plans or levels appear in one image, analyze only the largest/most complete plan and add a warning that the others were ignored. Do not merge different floors into one room list.
21. warnings: short strings explaining unreadability, ambiguity, irregular boxes, skipped openings, multiple plans, etc. Use [] if there are none.

OUTPUT CONTRACT
Return all five top-level keys: plan, rooms, doors, windows, warnings, even when a list is empty. Use JSON numbers (no quoted numbers), true/false booleans, and null where allowed. Do not add extra keys.

Schema:
{
  "plan": {
    "units": "m" | "ft" | "unknown",
    "total_size_text": string | null,
    "has_scale_bar": boolean,
    "style": "clean_digital" | "hand_drawn" | "photo_of_paper" | "other"
  },
  "rooms": [
    {
      "id": "r1",
      "name": string,
      "type": "living" | "bedroom" | "kitchen" | "bathroom" | "dining" | "corridor" | "storage" | "garage" | "balcony" | "stairs" | "office" | "other",
      "box": [x, y, w, h],
      "written_size": {"width": number, "depth": number, "unit": "m" | "ft"} | null,
      "confidence": number
    }
  ],
  "doors": [
    {"room_id": string, "wall": "north" | "south" | "east" | "west", "pos": number, "connects_to": string | null}
  ],
  "windows": [
    {"room_id": string, "wall": "north" | "south" | "east" | "west", "pos": number}
  ],
  "warnings": [string]
}

Format-only example (never copy its values):
{"plan":{"units":"m","total_size_text":null,"has_scale_bar":false,"style":"clean_digital"},"rooms":[{"id":"r1","name":"Drawing Room","type":"living","box":[0.12,0.2,0.35,0.4],"written_size":null,"confidence":0.82}],"doors":[{"room_id":"r1","wall":"south","pos":0.5,"connects_to":null}],"windows":[{"room_id":"r1","wall":"north","pos":0.4}],"warnings":[]}"""


class FloorPlanData(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)


class WrittenSize(FloorPlanData):
    width: float = Field(gt=0, le=10000)
    depth: float = Field(gt=0, le=10000)
    unit: Literal['m', 'ft']


class PlanMetadata(FloorPlanData):
    units: Literal['m', 'ft', 'unknown']
    total_size_text: str | None = Field(default=None, max_length=300)
    has_scale_bar: bool
    style: Literal['clean_digital', 'hand_drawn', 'photo_of_paper', 'other']


class FloorPlanRoom(FloorPlanData):
    id: str = Field(min_length=1, max_length=32, pattern=r'^[A-Za-z0-9_-]+$')
    name: str = Field(min_length=1, max_length=120)
    type: Literal['living', 'bedroom', 'kitchen', 'bathroom', 'dining', 'corridor', 'storage', 'garage', 'balcony', 'stairs', 'office', 'other']
    box: list[float] = Field(min_length=4, max_length=4)
    written_size: WrittenSize | None = None
    confidence: float = Field(ge=0, le=1)

    @field_validator('box')
    @classmethod
    def validate_box(cls, box):
        if any((not math.isfinite(value) for value in box)):
            raise ValueError('box values must be finite')
        x, y, width, height = box
        if not (0 <= x <= 1 and 0 <= y <= 1 and 0 < width <= 1 and 0 < height <= 1 and x + width <= 1 + 1e-9 and y + height <= 1 + 1e-9):
            raise ValueError('box must stay inside normalized 0..1 image bounds')
        return box


class FloorPlanDoor(FloorPlanData):
    room_id: str = Field(min_length=1, max_length=32)
    wall: Literal['north', 'south', 'east', 'west']
    pos: float = Field(ge=0, le=1)
    connects_to: str | None = Field(default=None, min_length=1, max_length=32)
    entrance: bool | None = None


class FloorPlanWindow(FloorPlanData):
    room_id: str = Field(min_length=1, max_length=32)
    wall: Literal['north', 'south', 'east', 'west']
    pos: float = Field(ge=0, le=1)


class FloorPlanAnalysis(FloorPlanData):
    plan: PlanMetadata
    rooms: list[FloorPlanRoom] = Field(max_length=200)
    doors: list[FloorPlanDoor] = Field(max_length=500)
    windows: list[FloorPlanWindow] = Field(max_length=500)
    warnings: list[str] = Field(max_length=100)

    @model_validator(mode='after')
    def validate_references(self):
        ids = [room.id for room in self.rooms]
        if len(ids) != len(set(ids)):
            raise ValueError('room ids must be unique')
        known = set(ids)
        for door in self.doors:
            if door.room_id not in known:
                raise ValueError(f'door room_id {door.room_id!r} does not match a room')
            if door.connects_to is not None and (door.connects_to not in known or door.connects_to == door.room_id):
                raise ValueError(f'door connects_to {door.connects_to!r} is invalid')
        for window in self.windows:
            if window.room_id not in known:
                raise ValueError(f'window room_id {window.room_id!r} does not match a room')
        return self


def positive_int_env(name, default, minimum=1000, maximum=MAX_COMPLETION_TOKENS_CAP):
    try:
        value = int(os.getenv(name, str(default)))
        return value if minimum <= value <= maximum else default
    except (TypeError, ValueError):
        return default


def validate_image_data_url(data_url):
    """Validate a single base64 PNG/JPEG/WebP floor-plan data URL; return safe data."""
    if not isinstance(data_url, str):
        raise ValueError('Floor plan image upload/attach karein.')
    text = data_url.strip()
    if not text or len(text) > MAX_IMAGE_DATA_URL:
        raise ValueError('Floor plan image bahut bari hai. Chhoti image (max 6 MB) upload karein.')
    match = re.fullmatch(r'data:image/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)', text, flags=re.IGNORECASE)
    if not match:
        raise ValueError('Floor plan ke liye PNG, JPEG ya WebP image upload karein.')
    try:
        raw = base64.b64decode(re.sub(r'\s+', '', match.group(2)), validate=True)
    except (binascii.Error, ValueError):
        raise ValueError('Floor plan image data valid nahi hai.')
    if not raw:
        raise ValueError('Floor plan image khali hai.')
    if len(raw) > MAX_IMAGE_BYTES:
        raise ValueError('Floor plan image data 6 MB se bari hai. Chhoti image try karein.')
    try:
        with Image.open(BytesIO(raw)) as image:
            fmt = image.format
            width, height = image.size
            image.verify()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise ValueError('Ye valid image file nahi hai.')
    if fmt not in ('PNG', 'JPEG', 'WEBP'):
        raise ValueError('Floor plan ke liye PNG, JPEG ya WebP image upload karein.')
    if width < 64 or height < 64:
        raise ValueError('Floor plan image bahut chhoti hai (minimum 64 x 64 pixels).')
    if width > MAX_IMAGE_SIDE or height > MAX_IMAGE_SIDE:
        raise ValueError(f'Floor plan image {MAX_IMAGE_SIDE} px se bari dimension support nahi karta.')
    mime = {'PNG': 'image/png', 'JPEG': 'image/jpeg', 'WEBP': 'image/webp'}[fmt]
    normalized = f'data:{mime};base64,{base64.b64encode(raw).decode("ascii")}'
    return normalized, {'width': width, 'height': height, 'bytes': len(raw), 'format': fmt}


def _number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    value = float(value)
    return value if math.isfinite(value) else None


def _warn(warnings, message):
    if message not in warnings and len(warnings) < 100:
        warnings.append(message[:500])


def _clean_box(raw, label, warnings):
    if not isinstance(raw, (list, tuple)) or len(raw) != 4:
        return raw
    values = [_number(value) for value in raw]
    if any(value is None for value in values):
        return list(raw)
    x, y, width, height = values
    tolerance = 0.002
    if not (-tolerance <= x <= 1 + tolerance and -tolerance <= y <= 1 + tolerance and 0 < width <= 1 + tolerance and 0 < height <= 1 + tolerance):
        return list(raw)
    left = min(max(x, 0.0), 1.0)
    top = min(max(y, 0.0), 1.0)
    clipped_width = min(width, 1.0 - left)
    clipped_height = min(height, 1.0 - top)
    if clipped_width <= 0 or clipped_height <= 0:
        return list(raw)
    result = [round(left, 6), round(top, 6), round(clipped_width, 6), round(clipped_height, 6)]
    if any(abs(a - b) > 1e-9 for a, b in zip(result, [x, y, width, height])):
        _warn(warnings, f'{label}: room box adjusted to stay inside normalized 0..1 bounds.')
    return result


def _clean_written_size(raw, label, warnings):
    if raw is None:
        return None
    if not isinstance(raw, dict):
        _warn(warnings, f'{label}: unreadable written_size set to null.')
        return None
    unit = raw.get('unit')
    if isinstance(unit, str):
        unit = unit.strip().lower()
        unit = {'m': 'm', 'meter': 'm', 'meters': 'm', 'metre': 'm', 'metres': 'm', 'ft': 'ft', 'feet': 'ft', 'foot': 'ft'}.get(unit)
    width = _number(raw.get('width'))
    depth = _number(raw.get('depth'))
    if unit not in ('m', 'ft') or width is None or depth is None or width <= 0 or depth <= 0:
        _warn(warnings, f'{label}: incomplete written_size set to null.')
        return None
    cleaned = dict(raw)
    cleaned.update(width=width, depth=depth, unit=unit)
    return cleaned


def _clean_plan(raw, warnings):
    if not isinstance(raw, dict):
        return raw
    plan = dict(raw)
    raw_units = plan.get('units')
    if isinstance(raw_units, str):
        units = raw_units.strip().lower()
        units = {'m': 'm', 'meter': 'm', 'meters': 'm', 'metre': 'm', 'metres': 'm', 'ft': 'ft', 'feet': 'ft', 'foot': 'ft'}.get(units) or (units if units in ('m', 'ft', 'unknown') else 'unknown')
        if units != raw_units:
            if raw_units.strip() and raw_units.strip().lower() not in ('m', 'ft', 'unknown'):
                _warn(warnings, f'Plan units {raw_units!r} mapped to {units!r}.')
            plan['units'] = units
    raw_style = plan.get('style')
    if isinstance(raw_style, str):
        style = raw_style.strip().lower()
        if style not in STYLES:
            _warn(warnings, f'Plan style {raw_style!r} mapped to "other".')
            style = 'other'
        plan['style'] = style
    total = plan.get('total_size_text')
    if isinstance(total, str):
        plan['total_size_text'] = total.strip() or None
    elif total is not None:
        plan['total_size_text'] = str(total)[:300]
    scale_bar = plan.get('has_scale_bar')
    if not isinstance(scale_bar, bool):
        if isinstance(scale_bar, str) and scale_bar.strip().lower() in ('true', 'false'):
            plan['has_scale_bar'] = scale_bar.strip().lower() == 'true'
        elif isinstance(scale_bar, (int, float)) and not isinstance(scale_bar, bool):
            plan['has_scale_bar'] = bool(scale_bar)
    return plan


def sanitize_floorplan_payload(raw):
    """Normalize minor provider deviations, then enforce the strict output contract."""
    if not isinstance(raw, dict):
        raise ValueError('Qwen ne JSON object return nahi kiya.')
    warnings = raw.get('warnings') if isinstance(raw.get('warnings'), list) else []
    warnings = [str(item)[:500] for item in warnings if isinstance(item, (str, int, float))][:100]
    payload = dict(raw)
    payload['warnings'] = warnings
    for key in ('rooms', 'doors', 'windows'):
        if key not in payload:
            payload[key] = []
        if not isinstance(payload[key], list):
            raise ValueError(f'Qwen floor plan JSON mein {key} list nahi hai.')
    payload['plan'] = _clean_plan(payload.get('plan'), warnings)
    rooms = []
    for index, raw_room in enumerate(payload['rooms']):
        if not isinstance(raw_room, dict):
            rooms.append(raw_room)
            continue
        room = dict(raw_room)
        label = f'Room {room.get("id") or index + 1}'
        raw_type = room.get('type')
        if isinstance(raw_type, str):
            key = raw_type.strip().lower()
            if key not in ROOM_TYPES:
                _warn(warnings, f'{label}: room type {raw_type!r} mapped to "other".')
                key = 'other'
            room['type'] = key
        elif raw_type is not None:
            _warn(warnings, f'{label}: invalid room type mapped to "other".')
            room['type'] = 'other'
        name = room.get('name')
        if not isinstance(name, str) or not name.strip():
            room['name'] = 'Unlabeled room'
            _warn(warnings, f'{label}: missing room name set to "Unlabeled room".')
        room['box'] = _clean_box(room.get('box'), label, warnings)
        room['written_size'] = _clean_written_size(room.get('written_size'), label, warnings)
        confidence = room.get('confidence')
        if isinstance(confidence, str):
            try:
                room['confidence'] = float(confidence)
            except ValueError:
                pass
        rooms.append(room)
    payload['rooms'] = rooms
    ids = {room.get('id') for room in rooms if isinstance(room, dict) and isinstance(room.get('id'), str)}
    cleaned_doors = []
    for raw_door in payload['doors']:
        if not isinstance(raw_door, dict):
            cleaned_doors.append(raw_door)
            continue
        door = dict(raw_door)
        if door.get('room_id') not in ids:
            _warn(warnings, f'Skipped door with unknown room_id {door.get("room_id")!r}.')
            continue
        if door.get('wall') not in WALLS:
            _warn(warnings, f'Skipped door for {door.get("room_id")}: invalid wall {door.get("wall")!r}.')
            continue
        pos = _number(door.get('pos'))
        if pos is None:
            _warn(warnings, f'Skipped door for {door.get("room_id")}: invalid position.')
            continue
        if not 0 <= pos <= 1:
            pos = min(max(pos, 0.0), 1.0)
            _warn(warnings, f'Door for {door.get("room_id")}: position clamped inside 0..1.')
        door['pos'] = round(pos, 6)
        connects = door.get('connects_to')
        if connects is not None and (connects not in ids or connects == door.get('room_id')):
            _warn(warnings, f'Door for {door.get("room_id")}: invalid connects_to cleared to null.')
            door['connects_to'] = None
        cleaned_doors.append(door)
    payload['doors'] = cleaned_doors
    cleaned_windows = []
    for raw_window in payload['windows']:
        if not isinstance(raw_window, dict):
            cleaned_windows.append(raw_window)
            continue
        window = dict(raw_window)
        if window.get('room_id') not in ids:
            _warn(warnings, f'Skipped window with unknown room_id {window.get("room_id")!r}.')
            continue
        if window.get('wall') not in WALLS:
            _warn(warnings, f'Skipped window for {window.get("room_id")}: invalid wall {window.get("wall")!r}.')
            continue
        pos = _number(window.get('pos'))
        if pos is None:
            _warn(warnings, f'Skipped window for {window.get("room_id")}: invalid position.')
            continue
        if not 0 <= pos <= 1:
            pos = min(max(pos, 0.0), 1.0)
            _warn(warnings, f'Window for {window.get("room_id")}: position clamped inside 0..1.')
        window['pos'] = round(pos, 6)
        cleaned_windows.append(window)
    payload['windows'] = cleaned_windows
    return payload


def parse_json_content(content):
    text = (content or '').strip()
    if text.startswith('```'):
        match = re.fullmatch(r'```(?:json)?\s*(.*?)\s*```', text, flags=re.DOTALL)
        if match:
            text = match.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find('{'), text.rfind('}')
        if start != -1 and end > start:
            try:
                return json.loads(text[start:end + 1])
            except json.JSONDecodeError:
                pass
        raise ValueError('Qwen ne valid floor plan JSON nahi diya. Dobara try karein ya image clear karein.')


def analyze_floorplan(image_data_url, api_key=None, model_name=None, client=None):
    """Analyze one floor-plan image with the image-only Qwen pipeline. No automatic retries."""
    normalized, _ = validate_image_data_url(image_data_url)
    model_name = model_name or os.getenv('GROQ_FLOORPLAN_MODEL', FLOORPLAN_MODEL)
    if client is None:
        if not api_key:
            raise ValueError('GROQ_API_KEY missing hai. Parent .env mein set karke server restart karein.')
        from groq import Groq
        client = Groq(api_key=api_key, timeout=120, max_retries=0)
    max_completion = positive_int_env('GROQ_FLOORPLAN_MAX_COMPLETION_TOKENS', DEFAULT_MAX_COMPLETION_TOKENS)
    messages = [
        {'role': 'system', 'content': FLOORPLAN_PROMPT},
        {
            'role': 'user',
            'content': [
                {'type': 'text', 'text': 'Analyze the attached 2D floor plan image. Return only the JSON object.'},
                {'type': 'image_url', 'image_url': {'url': normalized}},
            ],
        },
    ]
    result = client.chat.completions.create(
        model=model_name,
        messages=messages,
        temperature=0.1,
        max_completion_tokens=max_completion,
        response_format={'type': 'json_object'},
    )
    choice = result.choices[0]
    if choice.finish_reason == 'length':
        raise ValueError('Qwen ki floor plan response token limit par cut ho gayi. Image clearer karein ya GROQ_FLOORPLAN_MAX_COMPLETION_TOKENS badhayein. No automatic retry was sent.')
    if choice.finish_reason != 'stop':
        raise ValueError(f'Qwen floor plan response incomplete thi (finish_reason={choice.finish_reason}). No automatic retry was sent.')
    raw = parse_json_content(choice.message.content)
    payload = sanitize_floorplan_payload(raw)
    try:
        analysis = FloorPlanAnalysis.model_validate(payload)
    except ValidationError as exc:
        detail = '; '.join(
            f'{".".join(str(part) for part in error["loc"])}: {error["msg"]}'
            for error in exc.errors()[:3]
        )
        raise ValueError('Qwen ka floor plan output schema se match nahi kiya: ' + detail)
    return analysis
