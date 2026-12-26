"""Illustrative services coordinates, deliberately without engineering certification.

Branches indicate topology only, not coordinated installable conduit routes.
Wet rooms have no automatically placed general-purpose sockets.
"""
STATUS = 'Concept only — not engineer reviewed'


def _orthogonal_path(start, end, z_run):
    """Return a deterministic axis-aligned Manhattan polyline between two points."""
    points = [list(start)]
    if abs(start[2] - z_run) > 1e-6:
        points.append([start[0], start[1], z_run])
    if abs(end[0] - start[0]) > 1e-6:
        points.append([end[0], start[1], z_run])
    if abs(end[1] - start[1]) > 1e-6:
        points.append([end[0], end[1], z_run])
    if abs(end[2] - z_run) > 1e-6:
        points.append(list(end))
    return points


def _clamp_in_room(room, px, py, margin=0.14):
    return (
        max(room['x'] + margin, min(room['x'] + room['width'] - margin, px)),
        max(room['y'] + margin, min(room['y'] + room['depth'] - margin, py)),
    )


def electrical_plan(layout):
    rooms = layout['rooms']
    by_id = {r['id']: r for r in rooms}
    anchor = next((r for r in rooms if r['id'] == 'floor_lobby'), rooms[0])
    board = [anchor['x'] + 0.2, anchor['y'] + 0.15, 1.5]
    # Utility meter & main breaker near the front entrance (concept exterior entry point).
    entrance = next((o for o in layout['openings'] if o.get('entrance')), None)
    if entrance:
        mx = max(0.25, min(layout.get('width', anchor['x'] + anchor['width']) - 0.25, entrance['x'] + 0.85))
        my = max(0.08, entrance['y'] + 0.08)
    else:
        mx, my = max(0.2, anchor['x'] + 0.2), max(0.08, anchor['y'])
    utility_meter = [mx, my, 1.5]
    main_breaker = [mx, my, 1.15]
    earth_pit = [mx, max(0.0, my - 0.45), 0.05]

    devices = [
        dict(id='utility_meter', kind='meter', point=utility_meter),
        dict(id='main_breaker', kind='main_breaker', point=main_breaker),
        dict(id='earth_pit', kind='earth_pit', point=earth_pit),
        dict(id='distribution_board', kind='board', point=board),
    ]
    routes = [
        dict(id='main:incoming_feeder', circuit='main_feeder', points=_orthogonal_path(utility_meter, main_breaker, 1.5)),
        dict(id='main:breaker_to_db', circuit='main_feeder', points=_orthogonal_path(main_breaker, board, max(1.5, anchor['height'] - 0.18))),
        dict(id='main:earth_bond', circuit='earth', points=_orthogonal_path(earth_pit, board, 0.15)),
    ]
    from geometry import owners

    for room in rooms:
        if room.get('kind') == 'stairs':
            continue
        x, y, w, d, h = (room[k] for k in ('x', 'y', 'width', 'depth', 'height'))
        light = [x + w / 2, y + d / 2, h - 0.12]
        doors = [o for o in layout['openings'] if o['kind'] in ('door', 'portal') and room in owners(o, rooms)]
        switch = [x + 0.2, y + 0.13, 1.15]
        if doors:
            door = doors[0]
            if door['axis'] == 'x':
                switch = [
                    max(x + 0.18, min(x + w - 0.18, door['x'] - 0.18)),
                    door['y'] + (0.13 if abs(door['y'] - y) < 0.025 else -0.13),
                    1.15,
                ]
            else:
                switch = [
                    door['x'] + (0.13 if abs(door['x'] - x) < 0.025 else -0.13),
                    max(y + 0.18, min(y + d - 0.18, door['y'] - 0.18)),
                    1.15,
                ]
        for kind, point in [('light', light), ('switch', switch)]:
            devices.append(dict(id=room['id'] + ':' + kind, kind=kind, point=point))
        top = h - 0.15
        routes.append(dict(id=room['id'] + ':lighting', circuit='lighting', points=_orthogonal_path(board, switch, top)))
        routes.append(dict(id=room['id'] + ':switched', circuit='lighting', points=_orthogonal_path(switch, light, top)))

        wet_fixtures = any(f['room_id'] == room['id'] and f['kind'] in ('toilet', 'shower', 'kitchen') for f in layout['furniture'])
        if not wet_fixtures and room.get('kind') not in ('bathroom', 'hall', 'stairs', 'kitchen'):
            socket = [x + w - 0.18, y + d - 0.13, 0.35]
            devices.append(dict(id=room['id'] + ':socket', kind='socket', point=socket))
            routes.append(dict(id=room['id'] + ':power', circuit='power', points=_orthogonal_path(board, socket, top)))

        # Wet-area high-level exhaust fan (safe height, not a general socket).
        if room.get('kind') == 'bathroom':
            ex_x, ex_y = _clamp_in_room(room, x + w - 0.18, y + d - 0.18)
            exhaust = [ex_x, ex_y, max(1.9, h - 0.35)]
            devices.append(dict(id=room['id'] + ':exhaust', kind='exhaust', point=exhaust))
            routes.append(dict(id=room['id'] + ':exhaust_circuit', circuit='wet_exhaust', points=_orthogonal_path(switch, exhaust, top)))

    # Appliance / media / HVAC dedicated circuits driven by placed furniture.
    for item in layout['furniture']:
        room = by_id.get(item['room_id'])
        if not room or room.get('kind') == 'stairs':
            continue
        top = room['height'] - 0.15
        px, py = _clamp_in_room(room, item['x'], item['y'])
        kind = item['kind']

        if kind == 'ac_unit':
            point = [px, py, max(1.9, room['height'] - 0.55)]
            dev_id = item['id'] + ':ac_isolator'
            devices.append(dict(id=dev_id, kind='ac_isolator', point=point))
            routes.append(dict(id=item['id'] + ':ac', circuit='ac', points=_orthogonal_path(board, point, top)))
        elif kind in ('tv', 'media_console'):
            point = [px, py, 0.95 if kind == 'tv' else 0.45]
            dev_id = item['id'] + ':tv_outlet'
            devices.append(dict(id=dev_id, kind='tv_outlet', point=point))
            routes.append(dict(id=item['id'] + ':tv_data', circuit='tv_data', points=_orthogonal_path(board, point, top)))
        elif kind in ('fridge', 'stove'):
            point = [px, py, 1.05]
            dev_id = item['id'] + ':kitchen_outlet'
            devices.append(dict(id=dev_id, kind='kitchen_outlet', point=point))
            routes.append(dict(id=item['id'] + ':kitchen_power', circuit='kitchen', points=_orthogonal_path(board, point, top)))
        elif kind == 'washer':
            point = [px, py, 0.95]
            dev_id = item['id'] + ':appliance_outlet'
            devices.append(dict(id=dev_id, kind='kitchen_outlet', point=point))
            routes.append(dict(id=item['id'] + ':washer_power', circuit='kitchen', points=_orthogonal_path(board, point, top)))
        elif kind == 'ceiling_fan':
            point = [px, py, room['height'] - 0.12]
            dev_id = item['id'] + ':fan_drop'
            devices.append(dict(id=dev_id, kind='fan_drop', point=point))
            switch_dev = next((d for d in devices if d['id'] == room['id'] + ':switch'), None)
            origin = switch_dev['point'] if switch_dev else board
            routes.append(dict(id=item['id'] + ':fan_circuit', circuit='lighting', points=_orthogonal_path(origin, point, top)))

    circuit_counts = {}
    for route in routes:
        c = route['circuit']
        circuit_counts[c] = circuit_counts.get(c, 0) + 1
    device_counts = {}
    for dev in devices:
        k = dev['kind']
        device_counts[k] = device_counts.get(k, 0) + 1

    breakers = [
        dict(id='mcb_main', label='Main Isolator / MCCB', circuit='main_feeder', note='House main cut-off (concept)'),
        dict(id='rccb_main', label='RCCB / ELCB', circuit='wet_exhaust', note='Shock & leakage protection (concept)'),
    ]
    for circuit_name, label in [
        ('lighting', 'Lighting & Ceiling Fans MCB'),
        ('power', 'General Power Sockets MCB'),
        ('ac', 'Dedicated AC Isolator MCB'),
        ('tv_data', 'TV / Data Low-Voltage Line'),
        ('kitchen', 'Kitchen Heavy Appliances MCB'),
        ('wet_exhaust', 'Bathroom Exhaust MCB'),
    ]:
        if circuit_counts.get(circuit_name):
            breakers.append(dict(
                id=f'mcb_{circuit_name}',
                label=label,
                circuit=circuit_name,
                routes=circuit_counts[circuit_name],
            ))

    return dict(
        status=STATUS,
        devices=devices,
        routes=routes,
        breakers=breakers,
        summary=dict(
            circuits=sorted(circuit_counts.keys()),
            circuit_counts=circuit_counts,
            device_counts=device_counts,
            breaker_count=len(breakers),
            total_devices=len(devices),
            total_routes=len(routes),
        ),
        omissions=[
            'Load calculations',
            'Cable and protective-device sizing',
            'Earthing and bonding',
            'Wet-area and pool circuits',
            'Clash coordination',
            'Engineer approval',
        ],
    )


def plumbing_plan(layout):
    """Concept networks connected to a common riser; no hydraulic/slope design."""
    rooms = layout['rooms']
    anchor = next((r for r in rooms if r['id'] == 'vertical_core'), rooms[0])
    riser = [anchor['x'] + 0.15, anchor['y'] + 0.15, 0.1]
    storey_h = layout.get('storey_height', 3.45)

    # Concept tanks, pump, geyser, and main shutoff valve.
    equipment = [
        dict(id='main_valve', kind='valve', point=[riser[0], riser[1], 0.55]),
        dict(id='ugwt', kind='underground_tank', point=[riser[0] - 0.65, riser[1] - 0.55, -0.55], size=[1.1, 0.9, 0.85]),
        dict(id='water_pump', kind='pump', point=[riser[0] - 0.25, riser[1] - 0.15, 0.18], size=[0.28, 0.22, 0.24]),
        dict(id='overhead_tank', kind='overhead_tank', point=[riser[0], riser[1], storey_h + 0.65], size=[0.95, 0.95, 0.85]),
        dict(id='geyser', kind='geyser', point=[riser[0] + 0.12, riser[1] + 0.22, 1.75], size=[0.36, 0.36, 0.68]),
    ]

    routes = []
    fixtures = []
    offsets = {'cold': 0.0, 'hot': 0.12, 'drain': 0.24}

    for item in layout['furniture']:
        if item['kind'] not in ('kitchen', 'basin', 'shower', 'toilet', 'washer'):
            continue
        point = [item['x'], item['y'], 0.75 if item['kind'] in ('kitchen', 'basin', 'washer') else 0.15]
        fixtures.append(dict(id=item['id'], kind=item['kind'], point=point))
        circuits = ['cold', 'drain'] if item['kind'] in ('toilet', 'washer') else ['cold', 'hot', 'drain']
        for circuit in circuits:
            z = 0.12 if circuit == 'cold' else 0.19 if circuit == 'hot' else -0.08
            # Separate heights make systems readable; drain slope is not calculated.
            target = [point[0], point[1], 0.08 if circuit == 'drain' else point[2]]
            offset = offsets[circuit]
            points = [[riser[0] + offset, riser[1], z], [point[0], riser[1], z], [point[0], point[1], z], target]
            routes.append(dict(id=item['id'] + ':' + circuit, circuit=circuit, points=points))

    # Concept floor drains for wet rooms (bathroom & kitchen).
    floor_drains = []
    for room in rooms:
        if room.get('kind') in ('bathroom', 'kitchen'):
            dx = room['x'] + room['width'] * 0.5
            dy = room['y'] + room['depth'] * 0.5
            floor_drains.append(dict(id=room['id'] + ':floor_drain', room_id=room['id'], point=[dx, dy, 0.02]))
            routes.append(dict(
                id=room['id'] + ':floor_drain:drain',
                circuit='drain',
                points=[[riser[0] + offsets['drain'], riser[1], -0.08], [dx, riser[1], -0.08], [dx, dy, -0.08], [dx, dy, 0.02]],
            ))

    circuit_counts = {}
    for route in routes:
        c = route['circuit']
        circuit_counts[c] = circuit_counts.get(c, 0) + 1

    return dict(
        status=STATUS,
        riser=riser,
        fixtures=fixtures,
        equipment=equipment,
        floor_drains=floor_drains,
        routes=routes,
        summary=dict(
            fixture_count=len(fixtures),
            equipment_count=len(equipment),
            floor_drain_count=len(floor_drains),
            circuits=sorted(circuit_counts.keys()),
            circuit_counts=circuit_counts,
        ),
        omissions=[
            'Water demand and pressure',
            'Pipe sizing',
            'Drain slope and venting',
            'External supply/sewer connections',
            'Backflow protection',
            'Clash coordination',
            'Engineer approval',
        ],
    )
