"""Exportable concept electrical and plumbing overlays.

Colors identify circuits/systems, not certified conductor or hydraulic sizing.
"""
from mathutils import Vector
from services import electrical_plan, plumbing_plan


def add_electrical(layout, base, entity, box, cylinder, mat):
    plan = electrical_plan(layout)
    colors = {
        'main_feeder': mat((0.88, 0.14, 0.14), rough=0.35),
        'earth': mat((0.18, 0.78, 0.24), rough=0.45),
        'lighting': mat((1.0, 0.56, 0.04), rough=0.4),
        'power': mat((0.04, 0.55, 0.95), rough=0.4),
        'ac': mat((0.62, 0.25, 0.95), rough=0.4),
        'tv_data': mat((0.05, 0.85, 0.82), rough=0.35),
        'kitchen': mat((0.95, 0.28, 0.12), rough=0.4),
        'wet_exhaust': mat((0.12, 0.72, 0.52), rough=0.4),
    }
    plate = mat((0.94, 0.93, 0.88), rough=0.45)
    dark = mat((0.16, 0.18, 0.22), rough=0.35)
    for device in plan['devices']:
        point = device['point']
        pos = (point[0], point[1], base + point[2])
        entity('electrical:device:' + device['id'], 'Electrical device', pos)
        kind = device['kind']
        if kind == 'board':
            box('Concept distribution board', (0.42, 0.14, 0.56), pos, plate, True)
            box('Concept DB door frame', (0.36, 0.025, 0.46), (pos[0], pos[1] - 0.068, pos[2]), dark, True)
            # Row of colored MCB breaker toggles inside DB.
            for bi in range(6):
                bx = pos[0] - 0.125 + bi * 0.05
                bcol = colors['main_feeder'] if bi == 0 else colors['ac'] if bi == 4 else colors['lighting']
                box('Concept MCB breaker', (0.032, 0.035, 0.09), (bx, pos[1] - 0.085, pos[2] + 0.08), bcol, True)
            box('Concept RCCB switch', (0.065, 0.035, 0.09), (pos[0] - 0.08, pos[1] - 0.085, pos[2] - 0.08), colors['wet_exhaust'], True)
        elif kind == 'meter':
            box('Concept utility meter box', (0.28, 0.14, 0.36), pos, plate, True)
            box('Concept meter screen', (0.16, 0.02, 0.09), (pos[0], pos[1] - 0.072, pos[2] + 0.06), dark, True)
        elif kind == 'main_breaker':
            box('Concept main breaker box', (0.22, 0.12, 0.24), pos, plate, True)
            box('Concept main breaker toggle', (0.08, 0.04, 0.09), (pos[0], pos[1] - 0.07, pos[2]), colors['main_feeder'], True)
        elif kind == 'earth_pit':
            box('Concept earth pit cover', (0.30, 0.30, 0.06), pos, dark, True)
            cylinder('Concept earth rod', (0.04, 0.04, 0.14), (pos[0], pos[1], pos[2] + 0.06), colors['earth'])
        elif kind == 'light':
            cylinder('Concept downlight trim', (0.22, 0.22, 0.035), pos, plate)
            cylinder('Concept downlight lens', (0.15, 0.15, 0.018), (pos[0], pos[1], pos[2] - 0.018), colors['lighting'])
        elif kind == 'fan_drop':
            cylinder('Concept fan junction box', (0.14, 0.14, 0.05), pos, dark)
        elif kind == 'exhaust':
            box('Concept exhaust fan housing', (0.24, 0.10, 0.24), pos, plate, True)
            cylinder('Concept exhaust grille', (0.17, 0.17, 0.025), (pos[0], pos[1] - 0.04, pos[2]), dark)
        elif kind == 'ac_isolator':
            box('Concept AC isolator', (0.14, 0.055, 0.14), pos, plate, True)
            box('Concept AC indicator', (0.04, 0.02, 0.02), (pos[0], pos[1] - 0.035, pos[2] + 0.02), colors['ac'], True)
        elif kind == 'tv_outlet':
            box('Concept TV/data plate', (0.18, 0.045, 0.11), pos, plate, True)
            box('Concept TV/data port', (0.04, 0.02, 0.04), (pos[0], pos[1] - 0.03, pos[2]), colors['tv_data'], True)
        elif kind == 'kitchen_outlet':
            box('Concept heavy appliance outlet', (0.14, 0.05, 0.14), pos, plate, True)
            box('Concept appliance indicator', (0.04, 0.02, 0.02), (pos[0], pos[1] - 0.032, pos[2] + 0.02), colors['kitchen'], True)
        else:
            box('Concept ' + kind, (0.12, 0.045, 0.12), pos, plate, True)

    seen_bends = set()
    for route in plan['routes']:
        circuit = route['circuit']
        route_mat = colors.get(circuit, colors['power'])
        entity('electrical:' + route['id'], 'Electrical ' + circuit)
        pts = route['points']
        for start, end in zip(pts, pts[1:]):
            a = Vector((start[0], start[1], base + start[2]))
            b = Vector((end[0], end[1], base + end[2]))
            delta = b - a
            if delta.length < 0.001:
                continue
            diameter = 0.032 if circuit in ('ac', 'kitchen') else 0.024
            obj = cylinder('Concept circuit route', (diameter, diameter, delta.length), (a + b) / 2, route_mat)
            obj.rotation_euler = delta.to_track_quat('Z', 'Y').to_euler()
        # Subtle junction boxes at interior route bends for readable conduit topology.
        for mid in pts[1:-1]:
            key = (circuit, round(mid[0], 2), round(mid[1], 2), round(mid[2], 2))
            if key in seen_bends:
                continue
            seen_bends.add(key)
            box('Concept conduit junction', (0.06, 0.06, 0.05), (mid[0], mid[1], base + mid[2]), route_mat, True)


def add_plumbing(layout, base, entity, box, cylinder, mat, level, count):
    plan = plumbing_plan(layout)
    colors = {
        'cold': mat((0.02, 0.75, 0.9), rough=0.4),
        'hot': mat((0.94, 0.13, 0.09), rough=0.4),
        'drain': mat((0.34, 0.19, 0.08), rough=0.8),
    }
    tank_mat = mat((0.18, 0.34, 0.52), rough=0.55)
    metal = mat((0.55, 0.58, 0.62), rough=0.35)
    white = mat((0.92, 0.92, 0.9), rough=0.35)

    def pipe(label, start, end, diameter, material):
        a, b = Vector(start), Vector(end)
        delta = b - a
        if delta.length < 0.001:
            return
        obj = cylinder(label, (diameter, diameter, delta.length), (a + b) / 2, material)
        obj.rotation_euler = delta.to_track_quat('Z', 'Y').to_euler()

    for route in plan['routes']:
        circuit = route['circuit']
        entity('plumbing:' + route['id'], 'Plumbing ' + circuit)
        pts = route['points']
        diam = 0.065 if circuit == 'drain' else 0.036
        for start, end in zip(pts, pts[1:]):
            pipe(
                'Concept ' + circuit + ' pipe',
                (start[0], start[1], base + start[2]),
                (end[0], end[1], base + end[2]),
                diam,
                colors[circuit],
            )
        # Elbow collar fittings at pipe bends.
        for mid in pts[1:-1]:
            collar = diam * 1.45
            box('Concept pipe elbow', (collar, collar, collar), (mid[0], mid[1], base + mid[2]), colors[circuit], True)

    if plan['routes']:
        x, y, _ = plan['riser']
        storey_h = layout.get('storey_height', 3.45)
        for i, circuit in enumerate(colors):
            entity('plumbing:riser:' + circuit, 'Plumbing ' + circuit)
            pipe(
                'Concept ' + circuit + ' riser',
                (x + i * 0.12, y, base - 0.08),
                (x + i * 0.12, y, base + storey_h),
                0.075 if circuit == 'drain' else 0.04,
                colors[circuit],
            )

    # Tanks, pump, geyser, and main shutoff valve.
    for eq in plan.get('equipment', []):
        ex, ey, ez = eq['point']
        kind = eq['kind']
        pos = (ex, ey, base + ez)
        if kind == 'underground_tank' and level == 0:
            sx, sy, sz = eq.get('size', [1.1, 0.9, 0.85])
            entity('plumbing:equipment:' + eq['id'], 'Plumbing cold', pos)
            box('Concept UGWT tank', (sx, sy, sz), pos, tank_mat, True)
        elif kind == 'pump' and level == 0:
            sx, sy, sz = eq.get('size', [0.28, 0.22, 0.24])
            entity('plumbing:equipment:' + eq['id'], 'Plumbing cold', pos)
            cylinder('Concept water pump', (sx, sy, sz), pos, metal)
        elif kind == 'overhead_tank' and level == max(0, count - 1):
            sx, sy, sz = eq.get('size', [0.95, 0.95, 0.85])
            entity('plumbing:equipment:' + eq['id'], 'Plumbing cold', pos)
            cylinder('Concept overhead tank', (sx, sy, sz), pos, tank_mat)
        elif kind == 'geyser':
            sx, sy, sz = eq.get('size', [0.36, 0.36, 0.68])
            entity('plumbing:equipment:' + eq['id'], 'Plumbing hot', pos)
            cylinder('Concept water heater geyser', (sx, sy, sz), pos, white)
        elif kind == 'valve':
            entity('plumbing:equipment:' + eq['id'], 'Plumbing cold', pos)
            cylinder('Concept main shutoff valve', (0.09, 0.09, 0.05), pos, colors['hot'])

    # Wet-room floor drains.
    for drain in plan.get('floor_drains', []):
        dx, dy, dz = drain['point']
        pos = (dx, dy, base + dz)
        entity('plumbing:drain:' + drain['id'], 'Plumbing drain', pos)
        box('Concept floor drain grate', (0.14, 0.14, 0.02), pos, metal, True)
