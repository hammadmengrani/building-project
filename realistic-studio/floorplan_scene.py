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
        room_w = _round(box_w * width)
        room_d = _round(box_h * depth)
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
    door_entries = []

    for number, door in enumerate(analysis.get('doors', []), 1):
        room = by_id[door['room_id']]
        axis, fixed = _wall_position(room, door['wall'])
        center = _opening_center(room, door['wall'], door['pos'])
        explicit_entrance = door.get('entrance')
        opening = {
            'id': f'door_{number}', 'kind': 'door', 'axis': axis,
            'x': _round(center if axis == 'x' else fixed),
            'y': _round(fixed if axis == 'x' else center),
            'width': 0.9, 'bottom': 0.0, 'height': 2.2,
            'entrance': bool(explicit_entrance) if explicit_entrance is not None else False,
        }
        door_entries.append((door, opening))
        openings.append(opening)
        if door.get('connects_to') and len(owners(opening, rooms)) != 2:
            _warn(warnings, f"Extracted door {number} connects {door['room_id']} to {door['connects_to']}, but their preserved room boxes do not share this wall.")

    # Ensure at most one exterior entrance when not explicitly set on every exterior door.
    exterior_entries = [
        (door, opening) for door, opening in door_entries
        if door.get('connects_to') is None and len(owners(opening, rooms)) <= 1
    ]
    explicit_entrances = [opening for door, opening in exterior_entries if door.get('entrance') is True]
    if not explicit_entrances and exterior_entries:
        chosen = min(
            exterior_entries,
            key=lambda item: (item[1]['y'], abs(item[1]['x'] - width / 2.0)),
        )[1]
        for _, opening in exterior_entries:
            opening['entrance'] = (opening is chosen)
    elif len(explicit_entrances) > 1:
        chosen = min(
            explicit_entrances,
            key=lambda opening: (opening['y'], abs(opening['x'] - width / 2.0)),
        )
        for opening in explicit_entrances:
            opening['entrance'] = (opening is chosen)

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


def _shared_segment_metric(a, b, tol=0.025):
    """Return (axis, fixed, lo, hi) for the shared wall between two scene rooms, or None."""
    ax0, ay0, ax1, ay1 = a['x'], a['y'], a['x'] + a['width'], a['y'] + a['depth']
    bx0, by0, bx1, by1 = b['x'], b['y'], b['x'] + b['width'], b['y'] + b['depth']
    # Vertical shared wall (axis='y')
    if abs(ax1 - bx0) <= tol or abs(bx1 - ax0) <= tol:
        fixed = (ax1 + bx0) / 2.0 if abs(ax1 - bx0) <= tol else (bx1 + ax0) / 2.0
        lo, hi = max(ay0, by0), min(ay1, by1)
        if hi - lo >= 0.90 + 0.24 - 0.005:
            return ('y', _round(fixed), lo, hi)
    # Horizontal shared wall (axis='x')
    if abs(ay1 - by0) <= tol or abs(by1 - ay0) <= tol:
        fixed = (ay1 + by0) / 2.0 if abs(ay1 - by0) <= tol else (by1 + ay0) / 2.0
        lo, hi = max(ax0, bx0), min(ax1, bx1)
        if hi - lo >= 0.90 + 0.24 - 0.005:
            return ('x', _round(fixed), lo, hi)
    return None


def _openings_conflict(cand, existing, gap=0.05):
    c_pos = cand['x'] if cand['axis'] == 'x' else cand['y']
    c_fix = cand['y'] if cand['axis'] == 'x' else cand['x']
    for other in existing:
        if other['axis'] != cand['axis']:
            continue
        o_pos = other['x'] if other['axis'] == 'x' else other['y']
        o_fix = other['y'] if other['axis'] == 'x' else other['x']
        if abs(c_fix - o_fix) <= 0.12 and abs(c_pos - o_pos) < (cand['width'] + other['width']) / 2.0 + gap:
            return True
    return False


def repair_floorplan_scene(raw_scene):
    """Deterministically repair doors/openings/reachability WITHOUT moving rooms or adding furniture."""
    scene = Scene.model_validate(raw_scene).model_dump()
    rooms = scene['rooms']
    actions = []
    # 1. Keep only valid, non-overlapping openings attached to 1 or 2 exact room boundaries.
    kept = []
    for o in scene['openings']:
        rs = owners(o, rooms)
        if not 1 <= len(rs) <= 2:
            actions.append(f"Removed invalid opening {o['id']}.")
            continue
        if o['kind'] == 'window' and len(rs) != 1:
            actions.append(f"Removed interior window {o['id']}.")
            continue
        if _openings_conflict(o, kept):
            actions.append(f"Removed overlapping opening {o['id']}.")
            continue
        kept.append(o)

    # 2. Ensure exactly one exterior entrance door (prefer existing entrance, else southmost exterior door).
    exterior_doors = [o for o in kept if o['kind'] == 'door' and len(owners(o, rooms)) == 1]
    existing_entrances = [o for o in exterior_doors if o['entrance']]
    if len(existing_entrances) == 1:
        chosen = existing_entrances[0]
    elif exterior_doors:
        chosen = min(exterior_doors, key=lambda o: (o['y'], abs(o['x'] - scene['width'] / 2.0)))
    else:
        chosen = None
    for o in kept:
        if o['kind'] == 'door':
            o['entrance'] = (o is chosen)
        else:
            o['entrance'] = False

    # If no exterior door exists at all, add one on the southmost room's exterior south wall.
    if chosen is None and rooms:
        for room in sorted(rooms, key=lambda r: (r['y'], abs(r['x'] + r['width'] / 2.0 - scene['width'] / 2.0))):
            if room['width'] < 0.90 + 0.24:
                continue
            cand = {
                'id': 'door_entrance', 'kind': 'door', 'axis': 'x',
                'x': _round(room['x'] + room['width'] / 2.0), 'y': _round(room['y']),
                'width': 0.9, 'bottom': 0.0, 'height': 2.2, 'entrance': True,
            }
            if len(owners(cand, rooms)) == 1 and not _openings_conflict(cand, kept):
                kept.append(cand)
                chosen = cand
                actions.append(f"Added exterior entrance door on {room['name']}.")
                break

    # 3. BFS connectivity repair: connect every unreachable room via a shared wall door.
    def _build_graph():
        g = {r['id']: set() for r in rooms}
        for o in kept:
            if o['kind'] in ('door', 'portal'):
                rs = owners(o, rooms)
                if len(rs) == 2:
                    g[rs[0]['id']].add(rs[1]['id'])
                    g[rs[1]['id']].add(rs[0]['id'])
        return g

    def _reachable_from(g):
        if chosen is None:
            return set()
        roots = [r['id'] for r in owners(chosen, rooms)]
        seen = set(roots)
        stack = list(roots)
        while stack:
            cur = stack.pop()
            for nxt in g.get(cur, ()):
                if nxt not in seen:
                    seen.add(nxt)
                    stack.append(nxt)
        return seen

    by_id = {r['id']: r for r in rooms}
    next_idx = len(kept) + 1
    for _ in range(len(rooms) * 2):
        graph = _build_graph()
        reachable = _reachable_from(graph)
        unreachable = [r for r in rooms if r['id'] not in reachable]
        if not unreachable:
            break
        added = False
        # Pick the longest shared wall between any reachable and any unreachable room.
        candidates = []
        for rid in reachable:
            ra = by_id[rid]
            for rb in unreachable:
                seg = _shared_segment_metric(ra, rb, tol=0.05)
                if seg:
                    axis, fixed, lo, hi = seg
                    candidates.append((hi - lo, ra, rb, axis, fixed, lo, hi))
        candidates.sort(key=lambda item: -item[0])
        for _, ra, rb, axis, fixed, lo, hi in candidates:
            # Try center first, then shifted positions along the shared segment.
            margin = 0.90 / 2.0 + 0.12
            p_min, p_max = lo + margin, hi - margin
            if p_max < p_min - 1e-4:
                continue
            mid = (lo + hi) / 2.0
            tries = [min(max(mid, p_min), p_max)]
            steps = 5
            for s in range(steps + 1):
                tries.append(p_min + (p_max - p_min) * (s / steps))
            for pos in tries:
                cand = {
                    'id': f'door_fix_{next_idx}', 'kind': 'door', 'axis': axis,
                    'x': _round(pos if axis == 'x' else fixed),
                    'y': _round(fixed if axis == 'x' else pos),
                    'width': 0.9, 'bottom': 0.0, 'height': 2.2, 'entrance': False,
                }
                if len(owners(cand, rooms)) == 2 and not _openings_conflict(cand, kept):
                    kept.append(cand)
                    next_idx += 1
                    actions.append(f"Added door between {ra['name']} and {rb['name']}.")
                    added = True
                    break
            if added:
                break
        if not added:
            break

    scene['openings'] = kept
    errors = validate(scene)
    return scene, errors, actions


def _color(r, g, b):
    return {'r': float(r), 'g': float(g), 'b': float(b)}


def auto_furnish_scene(raw_scene, replace=False):
    """Deterministically populate rooms with sofa, TV, bed, kitchen, bathroom fixtures, etc.

    Preserves all room geometry, names, doors, and windows.
    """
    from geometry import bbox, intersects
    scene = Scene.model_validate(raw_scene).model_dump()
    rooms = scene['rooms']
    existing = [] if replace else list(scene.get('furniture') or [])
    placed_bboxes = [bbox(item) for item in existing]
    next_id = len(existing) + 1
    added = 0

    def _try_add(room, kind, w, d, h, cx, cy, rot_deg, color):
        nonlocal next_id, added
        margin = 0.14
        rx0, ry0 = room['x'] + margin, room['y'] + margin
        rx1, ry1 = room['x'] + room['width'] - margin, room['y'] + room['depth'] - margin
        eff_w = d if abs(rot_deg % 180 - 90) < 1 else w
        eff_d = w if abs(rot_deg % 180 - 90) < 1 else d
        if eff_w > rx1 - rx0 + 0.01 or eff_d > ry1 - ry0 + 0.01:
            return False
        cx = min(max(cx, rx0 + eff_w / 2.0), rx1 - eff_w / 2.0)
        cy = min(max(cy, ry0 + eff_d / 2.0), ry1 - eff_d / 2.0)
        item = {
            'id': f'furn_{next_id}',
            'room_id': room['id'],
            'kind': kind,
            'x': _round(cx),
            'y': _round(cy),
            'width': _round(w),
            'depth': _round(d),
            'height': _round(h),
            'rotation_deg': float(rot_deg),
            'color': color,
            'design_variant': 0,
        }
        ib = bbox(item)
        # Skip if overlapping another placed furniture item
        if any(intersects(ib, other) for other in placed_bboxes):
            return False
        # Skip if blocking a door leaf opening zone
        for o in scene['openings']:
            if o['kind'] != 'door':
                continue
            ox, oy, ow = o['x'], o['y'], o['width']
            db = (ox - ow / 2.0, oy - 0.55, ox + ow / 2.0, oy + 0.55) if o['axis'] == 'x' else (ox - 0.55, oy - ow / 2.0, ox + 0.55, oy + ow / 2.0)
            if intersects(ib, db):
                return False
        existing.append(item)
        placed_bboxes.append(ib)
        next_id += 1
        added += 1
        return True

    for room in rooms:
        kind = str(room.get('kind') or '').lower()
        name = str(room.get('name') or '').lower()
        rx, ry, rw, rd = room['x'], room['y'], room['width'], room['depth']
        cx, cy = rx + rw / 2.0, ry + rd / 2.0

        # Skip rooms that already have furniture unless replace=True
        if any(item['room_id'] == room['id'] for item in existing):
            continue

        if kind == 'bedroom' or 'bed' in name:
            _try_add(room, 'bed', 1.8, 2.0, 0.55, cx, ry + rd - 1.18, 0, _color(0.78, 0.72, 0.64))
            _try_add(room, 'wardrobe', 1.6, 0.58, 2.1, rx + rw - 0.96, ry + 0.48, 0, _color(0.46, 0.34, 0.24))
            _try_add(room, 'tv', 1.15, 0.10, 0.70, cx, ry + 0.28, 0, _color(0.12, 0.13, 0.16))

        elif kind == 'living' or any(k in name for k in ('lounge', 'drawing', 'living')):
            _try_add(room, 'sofa', 2.2, 0.9, 0.85, cx, ry + 0.68, 0, _color(0.32, 0.38, 0.46))
            _try_add(room, 'table', 1.1, 0.65, 0.45, cx, cy, 0, _color(0.55, 0.40, 0.26))
            _try_add(room, 'media_console', 1.6, 0.42, 0.52, cx, ry + rd - 0.40, 180, _color(0.28, 0.22, 0.18))
            _try_add(room, 'tv', 1.35, 0.10, 0.78, cx, ry + rd - 0.28, 180, _color(0.10, 0.11, 0.14))

        elif kind == 'kitchen' or 'kitchen' in name:
            _try_add(room, 'kitchen', min(2.4, max(1.4, rw - 0.5)), 0.62, 0.90, cx, ry + rd - 0.50, 0, _color(0.84, 0.82, 0.78))
            _try_add(room, 'fridge', 0.72, 0.72, 1.80, rx + 0.54, ry + 0.56, 0, _color(0.76, 0.78, 0.82))
            _try_add(room, 'stove', 0.62, 0.62, 0.90, rx + rw - 0.50, ry + 0.52, 0, _color(0.22, 0.24, 0.28))

        elif kind == 'bathroom' or 'bath' in name or 'washroom' in name:
            _try_add(room, 'toilet', 0.42, 0.68, 0.78, rx + 0.42, ry + rd - 0.52, 0, _color(0.95, 0.96, 0.97))
            _try_add(room, 'basin', 0.56, 0.44, 0.84, rx + rw - 0.46, ry + rd - 0.42, 0, _color(0.94, 0.95, 0.96))
            _try_add(room, 'shower', 0.90, 0.90, 2.0, rx + rw - 0.62, ry + 0.62, 0, _color(0.80, 0.88, 0.92))

        elif kind == 'dining' or 'dining' in name:
            _try_add(room, 'table', 1.6, 0.95, 0.76, cx, cy, 0, _color(0.50, 0.35, 0.22))
            _try_add(room, 'chair', 0.48, 0.48, 0.88, cx - 0.5, cy - 0.78, 0, _color(0.42, 0.30, 0.20))
            _try_add(room, 'chair', 0.48, 0.48, 0.88, cx + 0.5, cy + 0.78, 180, _color(0.42, 0.30, 0.20))

        elif kind == 'office' or 'study' in name:
            _try_add(room, 'table', 1.4, 0.70, 0.75, cx, ry + rd - 0.55, 0, _color(0.48, 0.34, 0.22))
            _try_add(room, 'chair', 0.50, 0.50, 0.92, cx, ry + rd - 1.25, 0, _color(0.24, 0.26, 0.30))

    scene['furniture'] = existing
    return scene, added, validate(scene)
