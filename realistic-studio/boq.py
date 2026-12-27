"""Formula-based concept BOQ (Bill of Quantities) and BOM (Bill of Materials).

Uses actual validated scene geometry, construction concept frame, electrical
concept circuits/devices, and plumbing concept routes/equipment.
Concept estimate only — NOT a certified engineering or procurement BOQ.
"""
from __future__ import annotations

import csv
import io
import math
from typing import Any

from construction import construction_plan
from geometry import walls
from services import STATUS, electrical_plan, plumbing_plan


def _polyline_length(points: list[list[float]]) -> float:
    total = 0.0
    for a, b in zip(points, points[1:]):
        total += math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))
    return total


def _iter_floors(scene: dict[str, Any]) -> list[dict[str, Any]]:
    floors = [scene]
    for upper in scene.get('upper_floors') or []:
        merged = dict(scene)
        merged.update(upper)
        floors.append(merged)
    return floors


def generate_boq_bom(scene: dict[str, Any], wall_thickness_m: float = 0.228) -> dict[str, Any]:
    """Return a deterministic BOQ + BOM dictionary for the given scene."""
    floors = _iter_floors(scene)
    storeys = len(floors)
    frame = construction_plan(scene)
    fq = frame['quantities']

    # 1. Civil & Wall quantities across all storeys
    gross_wall_area = 0.0
    opening_area = 0.0
    floor_area_by_kind: dict[str, float] = {}
    door_count = 0
    portal_count = 0
    window_count = 0

    for layout in floors:
        for _axis, _fixed, lo, hi, bottom, top in walls(layout):
            gross_wall_area += (float(hi) - float(lo)) * (float(top) - float(bottom))
        for op in layout.get('openings') or []:
            opening_area += float(op['width']) * float(op['height'])
            if op['kind'] == 'window':
                window_count += 1
            elif op['kind'] == 'portal':
                portal_count += 1
            elif op['kind'] == 'door':
                door_count += 1
        for room in layout.get('rooms') or []:
            area = float(room['width']) * float(room['depth'])
            rk = room.get('kind') or 'other'
            floor_area_by_kind[rk] = floor_area_by_kind.get(rk, 0.0) + area

    # geometry.walls() already cuts out door and window openings.
    net_wall_area = max(0.0, gross_wall_area)
    masonry_volume_m3 = net_wall_area * wall_thickness_m
    # Standard modular brick estimate (~500 bricks per m³ with mortar allowance)
    bricks_est = int(math.ceil(masonry_volume_m3 * 500))
    # Two-side plaster area (m²) and paintable area (m²)
    plaster_area_m2 = net_wall_area * 2.0
    paint_area_m2 = plaster_area_m2
    total_floor_area_m2 = sum(floor_area_by_kind.values())

    # Indicative RCC concrete mix (1:2:4 dry volume factor 1.54) for structure + footings
    total_concrete_m3 = fq['concrete_per_floor_m3'] * storeys + fq['footings_m3']
    dry_concrete_m3 = total_concrete_m3 * 1.54
    cement_m3 = dry_concrete_m3 * (1.0 / 7.0)
    cement_bags_50kg = int(math.ceil(cement_m3 / 0.035))
    sand_m3 = dry_concrete_m3 * (2.0 / 7.0)
    aggregate_m3 = dry_concrete_m3 * (4.0 / 7.0)

    # Masonry mortar (1:6 mix, ~30% wet mortar of brickwork volume, 1.33 dry factor)
    masonry_dry_mortar_m3 = masonry_volume_m3 * 0.30 * 1.33
    masonry_cement_bags = int(math.ceil((masonry_dry_mortar_m3 * (1.0 / 7.0)) / 0.035))
    masonry_sand_m3 = masonry_dry_mortar_m3 * (6.0 / 7.0)

    # Plaster mortar (1:4 mix, 12mm average thickness, 1.33 dry factor)
    plaster_dry_mortar_m3 = plaster_area_m2 * 0.012 * 1.33
    plaster_cement_bags = int(math.ceil((plaster_dry_mortar_m3 * (1.0 / 5.0)) / 0.035))
    plaster_sand_m3 = plaster_dry_mortar_m3 * (4.0 / 5.0)

    # Realistic concept reinforcement steel (~90 kg/m³ of total RCC concrete volume)
    column_steel_illustrative_kg = round(fq['illustrative_column_steel_per_floor_kg'] * storeys, 2)
    steel_kg = round(total_concrete_m3 * 90.0, 2)

    # Formwork / shuttering contact area: slab soffit + slab edges + beams + columns + footings sides
    footing_formwork_m2 = sum(2.0 * (f['width'] + f['depth']) * f['height'] for f in frame.get('footings', []))
    slab_edge_formwork_m2 = sum(2.0 * (s['width'] + s['depth']) * s['height'] for s in frame.get('slabs', [])) * storeys
    formwork_m2 = round(fq['formwork_per_floor_m2'] * storeys + footing_formwork_m2 + slab_edge_formwork_m2, 2)

    # 2. Electrical BOM across all storeys
    elec_devices: dict[str, int] = {}
    elec_conduit_m: dict[str, float] = {}
    breaker_count = 0
    for layout in floors:
        ep = electrical_plan(layout)
        for dev in ep['devices']:
            k = dev['kind']
            elec_devices[k] = elec_devices.get(k, 0) + 1
        for route in ep['routes']:
            c = route['circuit']
            elec_conduit_m[c] = elec_conduit_m.get(c, 0.0) + _polyline_length(route['points'])
        breaker_count += len(ep.get('breakers', []))

    # 3. Plumbing BOM across all storeys
    plumb_pipes_m: dict[str, float] = {}
    plumb_equipment: dict[str, int] = {}
    plumb_fixtures: dict[str, int] = {}
    floor_drain_count = 0
    for layout in floors:
        pp = plumbing_plan(layout)
        for route in pp['routes']:
            c = route['circuit']
            plumb_pipes_m[c] = plumb_pipes_m.get(c, 0.0) + _polyline_length(route['points'])
        for eq in pp.get('equipment', []):
            k = eq['kind']
            # UGWT & pump only once on ground, OHT once on roof
            if k in ('underground_tank', 'pump', 'overhead_tank') and plumb_equipment.get(k):
                continue
            plumb_equipment[k] = plumb_equipment.get(k, 0) + 1
        for fx in pp.get('fixtures', []):
            k = fx['kind']
            plumb_fixtures[k] = plumb_fixtures.get(k, 0) + 1
        floor_drain_count += len(pp.get('floor_drains', []))

    # 4. Furniture & Appliances BOM
    furniture_counts: dict[str, int] = {}
    for layout in floors:
        for item in layout.get('furniture') or []:
            k = item['kind']
            furniture_counts[k] = furniture_counts.get(k, 0) + 1

    # Flat itemized BOQ rows (ideal for tables & CSV export)
    items = [
        dict(category='Civil', item='RCC Concrete (Frame + Slabs + Footings)', quantity=round(total_concrete_m3, 2), unit='m³'),
        dict(category='Civil', item='Reinforcement Steel (est. 90 kg/m³ RCC)', quantity=steel_kg, unit='kg'),
        dict(category='Civil', item='Formwork / Shuttering Contact Area (incl. Footings & Edges)', quantity=formwork_m2, unit='m²'),
        dict(category='Civil', item='Cement — RCC Mix (50 kg bags, 1:2:4)', quantity=cement_bags_50kg, unit='bags'),
        dict(category='Civil', item='Sand — RCC Mix (Fine Aggregate, est.)', quantity=round(sand_m3, 2), unit='m³'),
        dict(category='Civil', item='Crush / Coarse Aggregate — RCC Mix (est.)', quantity=round(aggregate_m3, 2), unit='m³'),
        dict(category='Masonry', item='Brickwork / Block Masonry (net)', quantity=round(masonry_volume_m3, 2), unit='m³'),
        dict(category='Masonry', item='Bricks (approx. 500/m³)', quantity=bricks_est, unit='pcs'),
        dict(category='Masonry', item='Cement — Masonry Mortar (50 kg bags, 1:6)', quantity=masonry_cement_bags, unit='bags'),
        dict(category='Masonry', item='Sand — Masonry Mortar (1:6)', quantity=round(masonry_sand_m3, 2), unit='m³'),
        dict(category='Finishing', item='Internal/External Plaster (2 sides)', quantity=round(plaster_area_m2, 2), unit='m²'),
        dict(category='Finishing', item='Cement — Plaster Mortar (50 kg bags, 1:4, 12mm)', quantity=plaster_cement_bags, unit='bags'),
        dict(category='Finishing', item='Sand — Plaster Mortar (1:4, 12mm)', quantity=round(plaster_sand_m3, 2), unit='m³'),
        dict(category='Finishing', item='Paintable Wall Area', quantity=round(paint_area_m2, 2), unit='m²'),
        dict(category='Finishing', item='Total Flooring Area', quantity=round(total_floor_area_m2, 2), unit='m²'),
        dict(category='Openings', item='Doors', quantity=door_count, unit='nos'),
        dict(category='Openings', item='Portals / Archways', quantity=portal_count, unit='nos'),
        dict(category='Openings', item='Windows', quantity=window_count, unit='nos'),
        dict(category='Electrical', item='Breakers / MCBs + RCCB (concept schedule)', quantity=breaker_count, unit='nos'),
        dict(category='Plumbing', item='Floor Drains (wet rooms)', quantity=floor_drain_count, unit='nos'),
    ]
    for circuit, length in sorted(elec_conduit_m.items()):
        items.append(dict(category='Electrical', item=f'Conduit — {circuit}', quantity=round(length, 2), unit='m'))
    for dev_kind, count in sorted(elec_devices.items()):
        items.append(dict(category='Electrical', item=f'Device — {dev_kind}', quantity=count, unit='nos'))
    for circuit, length in sorted(plumb_pipes_m.items()):
        items.append(dict(category='Plumbing', item=f'Pipe — {circuit}', quantity=round(length, 2), unit='m'))
    for eq_kind, count in sorted(plumb_equipment.items()):
        items.append(dict(category='Plumbing', item=f'Equipment — {eq_kind}', quantity=count, unit='nos'))
    for furn_kind, count in sorted(furniture_counts.items()):
        items.append(dict(category='Furniture/Appliances', item=furn_kind, quantity=count, unit='nos'))

    return dict(
        status=STATUS,
        disclaimer='Concept estimate only — verify quantities, mix ratios, steel schedule, and market rates with a qualified engineer/QS before procurement.',
        storeys=storeys,
        summary=dict(
            total_floor_area_m2=round(total_floor_area_m2, 2),
            total_floor_area_sqft=round(total_floor_area_m2 * 10.7639, 1),
            net_wall_area_m2=round(net_wall_area, 2),
            total_concrete_m3=round(total_concrete_m3, 2),
            cement_bags_50kg=cement_bags_50kg,
            total_cement_bags_all_works=cement_bags_50kg + masonry_cement_bags + plaster_cement_bags,
            bricks_est=bricks_est,
            steel_kg=steel_kg,
            column_steel_illustrative_kg=column_steel_illustrative_kg,
            door_count=door_count,
            portal_count=portal_count,
            window_count=window_count,
            total_electrical_conduit_m=round(sum(elec_conduit_m.values()), 2),
            total_plumbing_pipe_m=round(sum(plumb_pipes_m.values()), 2),
            total_line_items=len(items),
        ),
        bom=dict(
            civil=dict(
                concrete_m3=round(total_concrete_m3, 2),
                steel_kg=steel_kg,
                column_steel_illustrative_kg=column_steel_illustrative_kg,
                formwork_m2=formwork_m2,
                cement_bags_50kg=cement_bags_50kg,
                sand_m3=round(sand_m3, 2),
                aggregate_m3=round(aggregate_m3, 2),
                masonry_m3=round(masonry_volume_m3, 2),
                bricks_est=bricks_est,
                masonry_cement_bags=masonry_cement_bags,
                masonry_sand_m3=round(masonry_sand_m3, 2),
            ),
            finishing=dict(
                plaster_area_m2=round(plaster_area_m2, 2),
                plaster_cement_bags=plaster_cement_bags,
                plaster_sand_m3=round(plaster_sand_m3, 2),
                paint_area_m2=round(paint_area_m2, 2),
                floor_area_m2=round(total_floor_area_m2, 2),
                floor_area_by_kind={k: round(v, 2) for k, v in sorted(floor_area_by_kind.items())},
            ),
            openings=dict(doors=door_count, portals=portal_count, windows=window_count),
            electrical=dict(
                devices=dict(sorted(elec_devices.items())),
                conduit_m={k: round(v, 2) for k, v in sorted(elec_conduit_m.items())},
                breaker_count=breaker_count,
            ),
            plumbing=dict(
                equipment=dict(sorted(plumb_equipment.items())),
                fixtures=dict(sorted(plumb_fixtures.items())),
                pipes_m={k: round(v, 2) for k, v in sorted(plumb_pipes_m.items())},
                floor_drains=floor_drain_count,
            ),
            furniture=dict(sorted(furniture_counts.items())),
        ),
        boq_items=items,
    )


def boq_to_csv(report: dict[str, Any]) -> str:
    """Serialize BOQ line items to CSV string."""
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=['category', 'item', 'quantity', 'unit'])
    writer.writeheader()
    for row in report.get('boq_items', []):
        writer.writerow(row)
    return buf.getvalue()
