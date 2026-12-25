"""Deterministic floor-plan JSON -> scene conversion without geometry adjustments."""
import math
import re
import statistics
from floorplan import FloorPlanAnalysis
from geometry import EPS, owners, validate
from schema import Scene

FT_TO_M = 0.3048
MAX_ROOMS = 24
ROOM_HEIGHT = 3.2
FLOOR_COLORS = {
    'living': (0.75, 0.65, 0.48), 'bedroom': (0.68, 0.56, 0.42),
    'kitchen': (0.74, 0.74, 0.69), 'bathroom': (0.66, 0.75, 0.78),
    'dining': (0.72, 0.62, 0.47), 'storage': (0.60, 0.60, 0.56),
    'garage': (0.54, 0.55, 0.56), 'balcony': (0.62, 0.66, 0.58),
    'stairs': (0.69, 0.66, 0.60), 'corridor': (0.72, 0.70, 0.64),
    'office': (0.70, 0.65, 0.55), 'other': (0.70, 0.67, 0.61),
}


def _round(value):
    return round(float(value), 4)


def _warn(warnings, message):
    message = str(message)[:300]
    if message not in warnings and len(warnings) < 100:
        warnings.append(message)


def _floor_color(kind):
    r, g, b = FLOOR_COLORS.get(kind, FLOOR_COLORS['other'])
    return {'r': float(r), 'g': float(g), 'b': float(b)}


def _footprint(plan, rooms, warnings):
    plan = plan or {}
    text = plan.get('total_size_text') or ''
    normalized = str(text).lower().replace('’', "'").replace('′', "'").replace('×', 'x').replace('–', '-')
    unit = None
    if re.search(r"(?:'|\bft\b|\bfeet\b|\bfoot\b)", normalized):
        unit = 'ft'
    elif re.search(r'\b(?:m|meter|meters|metre|metres)\b', normalized):
        unit = 'm'
    elif plan.get('units') in ('m', 'ft'):
        unit = plan['units']
    values = re.findall(r'(\d+(?:\.\d+)?)(?:\s*\'\s*-?\s*(\d+(?:\.\d+)?)\s*")?', normalized)
    dimensions = []
    for whole, inches in values[:2]:
        number = float(whole) + (float(inches) / 12.0 if inches else 0.0)
        if math.isfinite(number) and number > 0:
            dimensions.append(number)
    width = depth = None
    if len(dimensions) == 2 and unit:
        factor = FT_TO_M if unit == 'ft' else 1.0
        width, depth = dimensions[0] * factor, dimensions[1] * factor
        if not (5.0 <= width <= 60.0 and 5.0 <= depth <= 60.0):
            raise ValueError(f'Printed footprint {text!r} is outside the supported 5–60 m bounds; it was not changed.')
    if width is None or depth is None:
        scale_x, scale_y = [], []
        for room in rooms:
            written = room.get('written_size')
            if written and written.get('unit') in ('m', 'ft'):
                factor = FT_TO_M if written['unit'] == 'ft' else 1.0
                box_w, box_h = room['box'][2], room['box'][3]
                if box_w > 0 and box_h > 0:
                    scale_x.append(float(written['width']) * factor / box_w)
                    scale_y.append(float(written['depth']) * factor / box_h)
        if scale_x and scale_y:
            width, depth = statistics.median(scale_x), statistics.median(scale_y)
            _warn(warnings, 'Total footprint missing; estimated from printed room sizes and boxes.')
        else:
            width, depth = 10.0, 10.0
            _warn(warnings, 'Total footprint missing and no printed room sizes; assumed 10 × 10 m.')
        if not (5.0 <= width <= 60.0 and 5.0 <= depth <= 60.0):
            raise ValueError('Estimated footprint is outside the supported 5–60 m bounds; it was not changed.')
    return float(_round(width)), float(_round(depth))


def _room_infos(analysis, width, depth, warnings):
    infos = []
    for room in analysis['rooms']:
        box_x, box_y, box_w, box_h = room['box']
        written = room.get('written_size')
        if written and written.get('unit') in ('m', 'ft'):
            factor = FT_TO_M if written['unit'] == 'ft' else 1.0
            room_w = float(written['width']) * factor
            room_d = float(written['depth']) * factor
        else:
            room_w = box_w * width
            room_d = box_h * depth
            _warn(warnings, f"{room['id']}: printed size missing; estimated from the image box.")
        room_w, room_d = _round(room_w), _round(room_d)
        target_x = _round(box_x * width)
        target_y = _round(box_y * depth)
        if target_x + room_w > width + EPS or target_y + room_d > depth + EPS:
            _warn(warnings, f"{room['id']}: extracted room box/dimensions extend beyond the footprint; coordinates were preserved.")
        infos.append({
            'id': room['id'],
            'name': (room.get('name') or 'Unlabeled room')[:60],
            'type': room.get('type') or 'other',
            'width': room_w,
            'depth': room_d,
            'target_x': _round(target_x),
            'target_y': _round(target_y),
        })
    return infos


def _converted_scene(analysis, warnings):
    rooms_input = analysis['rooms']
    if not rooms_input:
        raise ValueError('Qwen extraction mein koi room nahi mila, isliye 2D floor map nahi ban sakta.')
    if len(rooms_input) > MAX_ROOMS:
        raise ValueError(f'Floor plan mein {len(rooms_input)} rooms hain; supported maximum {MAX_ROOMS} hai.')
    width, depth = _footprint(analysis.get('plan'), rooms_input, warnings)
    infos = _room_infos(analysis, width, depth, warnings)
    rooms = []
    for info in infos:
        x, topdown_y = info['target_x'], info['target_y']
        room_w, room_d = info['width'], info['depth']
        rooms.append({
            'id': info['id'], 'name': info['name'], 'kind': info['type'],
            'x': _round(x), 'y': _round(depth - (topdown_y + room_d)),
            'width': room_w, 'depth': room_d, 'height': ROOM_HEIGHT,
            'floor_color': _floor_color(info['type']),
            'interior_style': 'modern', 'furniture_scale': 1.0,
        })
    by_id = {room['id']: room for room in rooms}
    openings = []

    for number, door in enumerate(analysis.get('doors', []), 1):
        room = by_id[door['room_id']]
        axis, fixed = _wall_position(room, door['wall'])
        center = _opening_center(room, door['wall'], door['pos'])
        opening = {
            'id': f'door_{number}', 'kind': 'door', 'axis': axis,
            'x': _round(center if axis == 'x' else fixed),
            'y': _round(fixed if axis == 'x' else center),
            'width': 0.9, 'bottom': 0.0, 'height': 2.2,
            'entrance': door.get('connects_to') is None,
        }
        openings.append(opening)
        if door.get('connects_to') and len(owners(opening, rooms)) != 2:
            _warn(warnings, f"Extracted door {number} connects {door['room_id']} to {door['connects_to']}, but their preserved room boxes do not share this wall.")

    for number, window in enumerate(analysis.get('windows', []), 1):
        room = by_id[window['room_id']]
        axis, fixed = _wall_position(room, window['wall'])
        center = _opening_center(room, window['wall'], window['pos'])
        openings.append({
            'id': f'window_{number}', 'kind': 'window', 'axis': axis,
            'x': _round(center if axis == 'x' else fixed),
            'y': _round(fixed if axis == 'x' else center),
            'width': 1.2, 'bottom': 0.85, 'height': 1.35, 'entrance': False,
        })

    return {
        'architecture': None, 'materials': None, 'interior_style': 'modern',
        'width': width, 'depth': depth,
        'wall_color': {'r': 0.92, 'g': 0.88, 'b': 0.78},
        'accent_color': {'r': 0.45, 'g': 0.25, 'b': 0.16},
        'roof_color': {'r': 0.18, 'g': 0.20, 'b': 0.23},
        'rooms': rooms, 'openings': openings, 'furniture': [],
        'shape': 'rectangle', 'layout_variant': 0, 'storeys': 1, 'storey_height': 3.45,
        'upper_floors': [], 'vertical_core': None, 'site': None, 'access_roots': [],
    }


def _wall_position(room, wall):
    if wall == 'north':
        return 'x', _round(room['y'] + room['depth'])
    if wall == 'south':
        return 'x', _round(room['y'])
    if wall == 'west':
        return 'y', _round(room['x'])
    return 'y', _round(room['x'] + room['width'])


def _opening_center(room, wall, position):
    if wall in ('north', 'south'):
        return _round(room['x'] + float(position) * room['width'])
    return _round(room['y'] + room['depth'] - float(position) * room['depth'])


def scene_from_floorplan(packet):
    """Convert a validated FloorPlanAnalysis (or raw packet) into a local 2D scene."""
    analysis = packet if isinstance(packet, FloorPlanAnalysis) else FloorPlanAnalysis.model_validate(packet)
    data = analysis.model_dump(mode='json')
    warnings = list(data.get('warnings') or [])
    scene = Scene.model_validate(_converted_scene(data, warnings)).model_dump()
    for error in validate(scene):
        _warn(warnings, f'Imported geometry needs attention: {error}')
    return scene, warnings
