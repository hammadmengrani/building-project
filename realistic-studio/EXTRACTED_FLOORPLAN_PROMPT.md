# Extracted floor-plan prompt — app-compatible version

## Why the original prompt will not run as-is

`realistic-studio` text chat uses a **semantic brief** flow (`/api/interpret` → `DesignBrief` → local planner). It cannot accept fixed coordinates, exact door/window positions, or an output schema with `rooms[x_m,y_m,w_m,d_m]` / `warnings`. The local planner always calculates room positions, sizes and openings itself, so the original "copy geometry exactly / do not move or resize" task would be ignored, rejected, or produce an invalid brief.

The adapted prompt below keeps the same 7 rooms, relative sizes, zoning and finishes in the form the current text app supports. Exact coordinates/doors/windows remain a limitation of the text flow (the floor-plan image pipeline is currently hidden). It also leaves the plot/site fields out so the 30 × 40 ft footprint does not trigger the separate plot-size suggestion.

## Paste this into FORM AI chat

```text
Create a single-storey residential design brief for a 30 × 40 ft (9.144 × 12.192 m) rectangular house footprint. Use shape rectangle, entrance on the front/south side, flat roof, and connected internal circulation. This is a building footprint only: leave site/plot fields null and do not add parking, park, a swimming pool, or extra outdoor site features. Do not add a separate foyer, corridor, hallway, or circulation room; the local planner adds necessary circulation automatically.

Include exactly these 7 rooms with these approximate preferred target areas:
- Bedroom 1 (kind bedroom) — target about 13.4 m² (12 × 12 ft), with bed and wardrobe.
- Bedroom 2 (kind bedroom) — target about 12.3 m² (11 × 12 ft), with bed and wardrobe.
- Bathroom (kind bathroom) — target about 4.5 m² (6 × 8 ft), shared and not attached to a bedroom, with toilet, basin and shower.
- Lounge (kind living) — target about 13.4 m² (12 × 12 ft), with sofa, table and chairs.
- Kitchen (kind kitchen) — target about 8.4 m² (9 × 10 ft), with kitchen unit and basin.
- Drawing Room (kind living) — target about 15.6 m² (12 × 14 ft), with sofa, chairs and table.
- Store (kind storage) — target about 3.4 m² (6 × 6 ft), with wardrobe.

Treat these sizes as target areas and preferences, not fixed coordinates. Let the local planner adjust exact dimensions and positions slightly to fit while preserving all 7 rooms. Do not ask for more measurements and do not refuse; make reasonable estimates and list brief assumptions.

Keep the two bedrooms and the shared bathroom together in the private/rear zone, with the bathroom between or nearest the bedrooms. Keep the Lounge central, the Kitchen beside the Lounge, the Drawing Room on the opposite side of the Lounge from the Kitchen, and the Store near the Kitchen. Use zones front/rear/any for these relationships. Do not specify door or window coordinates, wall coordinates, or furniture transforms; the local engine calculates openings and furniture placement.

Use warm neutral plaster walls, oak/timber bedroom and Lounge floors, pale stone Drawing Room floor, ceramic Bathroom and Kitchen floors, and muted wood furniture with soft neutral upholstery. Use interior_style modern. Generate the complete semantic design brief so the app can create a 2D floor map and furnished 3D visualization.
```

## Original plan warnings to remember

- The text flow cannot reproduce exact foyer/courtyard/porch geometry; it will produce a regular planned layout with local halls and openings.
- Original door widths are only a 2–3 ft range; wall thickness and ceiling height are not specified.
- The main entrance at `y = 31` is not on the outer plot edge (`y = 40`); it is intended at the end of the covered foyer beside the unroofed south-east yard/porch.
- No separate Circulation/Corridor room should be requested; the local engine adds circulation nodes itself.
