"""Template-free rectangular room layout solver using Google OR-Tools CP-SAT.

The LLM supplies architectural intent (rooms, target areas, zones, adjacencies,
separations) — never coordinates. This solver optimizes room placement on an
integer grid (default 0.3 m ≈ 1 ft) under strict non-overlap and dimension rules.

Returns a list of room dicts matching `planner.py`, or None when `ortools` is not
installed, the layout is infeasible within the time budget, or the brief is not a
single-storey rectangular layout. Callers safely fall back to the legacy planner.
"""
from __future__ import annotations

import math
from typing import Any

try:
    from ortools.sat.python import cp_model
    HAS_ORTOOLS = True
except ImportError:  # pragma: no cover - covered by fallback path
    cp_model = None
    HAS_ORTOOLS = False


def _round4(v: float) -> float:
    return round(float(v), 4)


def _min_side_m(intent: Any, min_area_map: dict[str, float]) -> float:
    kind = intent.kind
    base = 3.0 if kind == 'bedroom' else 2.2 if kind in ('living', 'dining', 'kitchen', 'garage', 'gym') else 1.65
    if intent.minimum_width:
        base = max(base, float(intent.minimum_width) + 0.18)
    return base


def _target_dims(intent: Any, min_area_map: dict[str, float], scale: float) -> tuple[float, float]:
    area = max(min_area_map.get(intent.kind, 6.0), float(intent.target_area or 10.0)) * scale
    if intent.minimum_area:
        area = max(area, float(intent.minimum_area))
    if intent.maximum_area:
        area = min(area, float(intent.maximum_area))
    # Slight architectural aspect ratio (1.15–1.35) avoids monotonous squares.
    aspect = 1.25 if intent.kind in ('living', 'kitchen', 'garage') else 1.12
    w = math.sqrt(area * aspect)
    d = area / max(w, 0.1)
    min_s = _min_side_m(intent, min_area_map)
    if w < min_s:
        w = min_s
        d = max(min_s, area / w)
    if d < min_s:
        d = min_s
        w = max(min_s, area / d)
    return w, d


def _add_shared_wall(
    model: Any,
    a: dict[str, Any],
    b: dict[str, Any],
    min_overlap: int,
    prefix: str,
) -> Any:
    """Return a BoolVar that is True iff rooms a and b share a wall segment >= min_overlap."""
    adj = model.NewBoolVar(f'{prefix}_adj')
    # 4 possible touching sides: a right == b left, b right == a left, a top == b bottom, b top == a bottom.
    sides = []

    for idx, (cond, lo1, hi1, lo2, hi2) in enumerate([
        (a['x2'] == b['x1'], a['y1'], a['y2'], b['y1'], b['y2']),
        (b['x2'] == a['x1'], a['y1'], a['y2'], b['y1'], b['y2']),
        (a['y2'] == b['y1'], a['x1'], a['x2'], b['x1'], b['x2']),
        (b['y2'] == a['y1'], a['x1'], a['x2'], b['x1'], b['x2']),
    ]):
        s = model.NewBoolVar(f'{prefix}_s{idx}')
        model.Add(cond).OnlyEnforceIf(s)
        model.Add(hi1 - lo2 >= min_overlap).OnlyEnforceIf(s)
        model.Add(hi2 - lo1 >= min_overlap).OnlyEnforceIf(s)
        sides.append(s)

    model.Add(sum(sides) >= 1).OnlyEnforceIf(adj)
    model.Add(sum(sides) == 0).OnlyEnforceIf(adj.Not())
    return adj


def solve_rectangular_rooms(
    brief: Any,
    min_area_map: dict[str, float],
    grid_m: float = 0.3,
    time_limit_s: float = 3.0,
) -> list[dict[str, Any]] | None:
    """Solve room placement for a rectangular brief with OR-Tools CP-SAT.

    Returns a list of room dicts (without openings/furniture) or None to fall back.
    """
    if not HAS_ORTOOLS:
        return None
    if brief.shape != 'rectangle':
        return None

    usable_intents = [r for r in brief.rooms if r.kind != 'hall']
    if len(usable_intents) < 2 or len(usable_intents) > 12:
        return None

    # Grid conversion: snap plot bounds conservatively inside brief.width / brief.depth.
    W = int(math.floor(float(brief.width) / grid_m + 1e-6))
    D = int(math.floor(float(brief.depth) / grid_m + 1e-6))
    if W < 12 or D < 12:
        return None

    total_plot_area = float(brief.width) * float(brief.depth)
    raw_target_sum = sum(max(min_area_map.get(r.kind, 6.0), float(r.target_area or 10.0)) for r in usable_intents)
    # Gently scale targets if plot is larger/smaller than the sum of requested room areas.
    # Always allow a central hub room (living/lounge) to stay generous without eating the whole house.
    scale = min(1.35, max(0.75, (total_plot_area * 0.90) / max(raw_target_sum, 1.0)))

    model = cp_model.CpModel()
    rv: dict[str, dict[str, Any]] = {}
    x_ivs, y_ivs = [], []
    min_door_overlap = max(4, int(math.ceil(1.2 / grid_m)))

    objective_terms = []

    for r in usable_intents:
        min_s = max(5, int(math.ceil(_min_side_m(r, min_area_map) / grid_m)))
        tw_m, td_m = _target_dims(r, min_area_map, scale)
        # Allow a clean flexible band around target dimensions (never stretching to 2x!).
        max_w = min(W, max(min_s + 2, int(math.ceil(tw_m * 1.45 / grid_m))))
        max_d = min(D, max(min_s + 2, int(math.ceil(td_m * 1.45 / grid_m))))
        min_w = min(max_w, max(min_s, int(math.floor(tw_m * 0.72 / grid_m))))
        min_d = min(max_d, max(min_s, int(math.floor(td_m * 0.72 / grid_m))))

        x1 = model.NewIntVar(0, W - min_w, f'{r.id}_x1')
        y1 = model.NewIntVar(0, D - min_d, f'{r.id}_y1')
        w = model.NewIntVar(min_w, max_w, f'{r.id}_w')
        d = model.NewIntVar(min_d, max_d, f'{r.id}_d')
        x2 = model.NewIntVar(min_w, W, f'{r.id}_x2')
        y2 = model.NewIntVar(min_d, D, f'{r.id}_y2')
        model.Add(x2 == x1 + w)
        model.Add(y2 == y1 + d)

        x_ivs.append(model.NewIntervalVar(x1, w, x2, f'{r.id}_ix'))
        y_ivs.append(model.NewIntervalVar(y1, d, y2, f'{r.id}_iy'))

        rv[r.id] = dict(intent=r, x1=x1, y1=y1, x2=x2, y2=y2, w=w, d=d)

        # Hard rule: bedrooms & living/public rooms must touch at least one exterior wall (for real windows).
        if r.kind in ('bedroom', 'living', 'dining', 'kitchen'):
            on_l = model.NewBoolVar(f'{r.id}_ext_l')
            on_r = model.NewBoolVar(f'{r.id}_ext_r')
            on_f = model.NewBoolVar(f'{r.id}_ext_f')
            on_b = model.NewBoolVar(f'{r.id}_ext_b')
            model.Add(x1 == 0).OnlyEnforceIf(on_l)
            model.Add(x2 == W).OnlyEnforceIf(on_r)
            model.Add(y1 == 0).OnlyEnforceIf(on_f)
            model.Add(y2 == D).OnlyEnforceIf(on_b)
            model.Add(on_l + on_r + on_f + on_b >= 1)

        # Soft objective 1: target width/depth fidelity (prevents 50 m² over-stretched rooms!).
        tw_c = max(min_w, min(max_w, int(round(tw_m / grid_m))))
        td_c = max(min_d, min(max_d, int(round(td_m / grid_m))))
        dw = model.NewIntVar(0, W, f'{r.id}_dw')
        dd = model.NewIntVar(0, D, f'{r.id}_dd')
        model.AddAbsEquality(dw, w - tw_c)
        model.AddAbsEquality(dd, d - td_c)
        objective_terms.append(-18 * (dw + dd))

        # Soft objective 2: zone placement (front near y=0, rear near y=D).
        if r.zone == 'front':
            objective_terms.append(-3 * y1)
        elif r.zone == 'rear':
            objective_terms.append(3 * y2)

        # Soft objective 3: compact room shape (penalize skinny rectangles).
        shape_diff = model.NewIntVar(0, max(W, D), f'{r.id}_shape')
        model.AddAbsEquality(shape_diff, w - d)
        objective_terms.append(-4 * shape_diff)

    # Hard rule: zero overlaps.
    model.AddNoOverlap2D(x_ivs, y_ivs)

    # Hard rule: attached bathrooms must share a door-sized wall with their bedroom.
    by_id = {r.id: r for r in usable_intents}
    for r in usable_intents:
        if r.attached_to and r.attached_to in rv:
            adj_var = _add_shared_wall(model, rv[r.id], rv[r.attached_to], min_door_overlap, f'att_{r.id}')
            model.Add(adj_var == 1)

    # Soft objective 4: explicit architectural intent from LLM (adjacencies & separations).
    seen_pairs = set()
    for pair in getattr(brief, 'adjacencies', []) or []:
        if len(pair) != 2:
            continue
        a_id, b_id = pair
        if a_id in rv and b_id in rv and a_id != b_id:
            key = tuple(sorted((a_id, b_id)))
            if key in seen_pairs:
                continue
            seen_pairs.add(key)
            adj = _add_shared_wall(model, rv[a_id], rv[b_id], min_door_overlap, f'req_{key[0]}_{key[1]}')
            objective_terms.append(45 * adj)

    for pair in getattr(brief, 'separations', []) or []:
        if len(pair) != 2:
            continue
        a_id, b_id = pair
        if a_id in rv and b_id in rv and a_id != b_id:
            key = tuple(sorted((a_id, b_id)))
            adj = _add_shared_wall(model, rv[a_id], rv[b_id], min_door_overlap, f'sep_{key[0]}_{key[1]}')
            objective_terms.append(-35 * adj)

    # Natural connectivity bonus: living/lounge rooms should act as a natural hub touching other rooms.
    hub_rooms = [r for r in usable_intents if r.kind == 'living']
    if hub_rooms:
        hub = hub_rooms[0]
        for other in usable_intents:
            if other.id == hub.id:
                continue
            if other.attached_to:
                continue
            key = tuple(sorted((hub.id, other.id)))
            if key in seen_pairs:
                continue
            adj = _add_shared_wall(model, rv[hub.id], rv[other.id], min_door_overlap, f'hub_{other.id}')
            objective_terms.append(22 * adj)

    model.Maximize(sum(objective_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = time_limit_s
    solver.parameters.random_seed = int(getattr(brief, 'layout_variant', 0) or 0)
    solver.parameters.num_search_workers = 1

    status = solver.Solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None

    rooms = []
    for r in usable_intents:
        v = rv[r.id]
        x = solver.Value(v['x1']) * grid_m
        y = solver.Value(v['y1']) * grid_m
        w = solver.Value(v['w']) * grid_m
        d = solver.Value(v['d']) * grid_m
        # Snap exact outer edges cleanly to plot width/depth to avoid microscopic rounding gaps.
        if solver.Value(v['x2']) == W:
            w = float(brief.width) - x
        if solver.Value(v['y2']) == D:
            d = float(brief.depth) - y
        floor_color = (
            r.floor_color.model_dump()
            if r.floor_color
            else brief.bedroom_floor_color.model_dump()
            if r.kind == 'bedroom'
            else brief.floor_color.model_dump()
        )
        record: dict[str, Any] = dict(
            id=r.id,
            name=r.name,
            kind=r.kind,
            x=_round4(x),
            y=_round4(y),
            width=_round4(w),
            depth=_round4(d),
            height=brief.ceiling_height,
            floor_color=floor_color,
            interior_style=r.interior_style or brief.interior_style,
            furniture_scale=r.furniture_scale,
        )
        if r.materials:
            record['materials'] = r.materials.model_dump(exclude_none=True)
        rooms.append(record)

    return rooms
