# House prompt — entrance into TV Lounge + large connected Drawing Room

**Kaise use karein:** Neeche diya gaya English prompt copy karke FORM AI chat me paste karein (koi floor-plan image attach na karein). Roman Urdu summary neeche hai.

```text
Design a NEW single-storey rectangular family house, footprint 14 m wide × 16 m deep, flat roof, front-center main entrance, 3.2 m clear ceiling height, 1 storey total, no stairs, no lift, no basement. North is at the top. No floor-plan image is attached; work from the requirements below.

MANDATORY LAYOUT RELATIONSHIPS:
- The main entrance door MUST open directly into the TV Lounge. Do not create a separate foyer, porch room, lobby, corridor, or hallway before the TV Lounge.
- The TV Lounge MUST share a wall with the Drawing Room and connect directly to it through a wide internal door/portal. Do not place a corridor or another room between them.
- The TV Lounge is the main hub of the house. All rooms must be reachable from it through real doors; keep furniture clear of doors and walking paths.
- Make the Drawing Room clearly larger than the TV Lounge (target about 30 m², minimum 24 m²).

Complete ground-floor room program — include every room listed, do not add any other rooms:
- TV Lounge (id tv_lounge, kind living) — target_area about 20 m², minimum_area 16 m², zone front. This room MUST contain the main entrance. Furniture: sofa, sofa, chair, table, tv, media_console, ac_unit, ceiling_fan. The TV and sofa are required here.
- Drawing Room (id drawing_room, kind living) — target_area about 30 m², minimum_area 24 m², zone front, directly adjacent to tv_lounge. Formal larger room for guests. Furniture: sofa, sofa, chair, chair, table, media_console, tv, ac_unit, ceiling_fan.
- Dining Hall (id dining_hall, kind dining) — target_area about 14 m², zone any, adjacent to tv_lounge and/or drawing_room. Furniture: table, chair, chair, chair, chair, ac_unit, ceiling_fan.
- Kitchen (id kitchen, kind kitchen) — target_area about 12 m², zone any. Furniture: kitchen, fridge, stove, ac_unit, ceiling_fan.
- Master Bedroom (id master_bedroom, kind bedroom) — target_area about 16 m², zone rear. Furniture: bed, wardrobe, tv, ac_unit, ceiling_fan.
- Master Washroom (id master_bathroom, kind bathroom) — target_area about 5 m², zone rear, attached_to exact bedroom id "master_bedroom". Furniture: toilet, basin, shower.
- Bedroom 2 (id bedroom_2, kind bedroom) — target_area about 12 m², zone rear. Furniture: bed, wardrobe, ac_unit, ceiling_fan.
- Bedroom 3 (id bedroom_3, kind bedroom) — target_area about 11 m², zone rear. Furniture: bed, wardrobe, ac_unit, ceiling_fan.
- Shared Washroom (id shared_washroom, kind bathroom) — target_area about 4.5 m², zone front or any, not attached, easily accessible from the TV Lounge and Drawing Room. Furniture: toilet, basin, shower.
- Store Room (id store, kind storage) — target_area about 4 m², zone rear. Furniture: box, wardrobe.
- Utility / Laundry Room (id utility, kind utility) — target_area about 4 m², zone rear. Furniture: washer, box, cylinder.

Do not add an attached bathroom to any bedroom other than master_bedroom. Do not add a garage room, stairs room, basement, or upper floor. Do not add a corridor/foyer room; the local planner may only add circulation if strictly required to connect the listed rooms. Preserve all listed room IDs and the room count. Treat target areas as preferences except the Drawing Room minimum of 24 m²; let the local planner adjust exact room dimensions and positions to fit while keeping the entrance into tv_lounge and a direct tv_lounge–drawing_room connection. Do not specify coordinates, wall positions, door positions, or window positions; the local engine calculates openings and furniture placement. Provide exterior windows for habitable rooms and a window/ventilation opening for bathrooms where possible.

Style: contemporary warm modern family home. Exterior warm ivory/cream plaster with muted terracotta or walnut accents and a dark charcoal flat roof. TV Lounge: warm oak timber-look floor, cream/beige sofa upholstery, walnut furniture, pale stone accents. Drawing Room: pale marble/stone-look formal floor, cream and muted rust formal seating. Bedrooms: warm timber floors, soft neutral linen and oak/walnut furniture. Kitchen and washrooms: light ceramic tile floors with clean neutral finishes. Keep all unspecified colors as null/defaults.

Services and visualization components: include the locally generated concept electrical layout (lighting, switches, sockets, TV/data outlet, AC isolators, kitchen appliances, bathroom exhaust and ceiling fans), concept plumbing (cold water, hot water, drainage, floor drains in kitchen and bathrooms, overhead tank, underground tank, pump, geyser and shutoff valve), and construction-concept layers (concrete frame, illustrative column reinforcement cages and column shuttering). Clearly label all services and construction quantities as concept visualizations, not construction-approved design.

Do not ask for more measurements and do not refuse: make reasonable estimates and list brief assumptions. Generate the complete semantic design brief so the app can create the 2D floor map, furnished 3D visualization, BOQ/BOM concept estimate and viewable service layers.
```

## Roman Urdu summary

- **Ghar:** single-storey, 14 × 16 m rectangular footprint, flat roof, front-center entrance.
- **Main door → TV Lounge:** entrance seedha TV Lounge me khulega; alag foyer/corridor nahi.
- **TV Lounge:** sofa + TV + media console + table + AC + fan; yehi main hub hai.
- **Drawing Room:** TV Lounge ke saath shared wall aur wide door/portal se connected; area target **30 m²**, minimum **24 m²** — lounge se bara.
- **Washrooms:** ek shared washroom (toilet, basin, shower) lounge/drawing room se accessible; Master Bedroom ke saath attached master washroom bhi.
- **Baaki components:** Dining Hall, Kitchen (fridge/stove), 3 bedrooms, Store, Utility/Laundry (washer), tamam rooms ke doors/windows, furniture, electrical concept, plumbing concept aur construction concept layers.
- **App compatibility:** supported room kinds/furniture use kiye gaye hain; coordinates/door positions prompt me nahi diye — local planner calculate karega.

## Generate hone ke baad check karein

1. Main entrance ka door **TV Lounge** me khulta ho, kisi corridor ya Drawing Room me nahi.
2. **TV Lounge aur Drawing Room** direct connected hon; Drawing Room lounge se bara ho (minimum 24 m²).
3. TV Lounge me **sofa aur TV** placed hon; furniture doors ke raaste se clear ho.
4. **Shared washroom** accessible ho aur Master Bedroom ka attached washroom connected ho.
5. Har room reachable ho; bedrooms me exterior windows hon; doors/windows overlap na karein.
