# Large single-storey house with parking — fast app-compatible prompt

**Will it build?** Haan, ye version pichhle 3-storey plan se kaafi halka hai taake Blender 6-minute window me comfortably complete ho sake. Isi program ka equivalent local brief `compile_brief` par test kiya gaya hai: single storey, 16 × 18 m footprint, 34 × 34 m plot, 4 parking bays, 70 m² park/lawn, 7 × 3.5 m pool, tamam rooms aur furniture valid nikle (`0` validation errors).

Copy the block below into FORM AI chat:

```text
Design a large luxury single-storey residential house (bungalow) on a 34 × 34 m plot. Building footprint: 16 × 18 m, shape rectangle, flat roof, front-center entrance, 3.3 m clear ceiling height, 1 storey total, no stairs and no lift. Use modern interior_style with warm neutral plaster walls, oak and walnut timber, pale stone and marble, ceramic wet-area finishes, and muted wood furniture with soft neutral upholstery. Leave unspecified colors as null/defaults.

Site: width 34 m, depth 34 m, parking_spaces 4, park_area 70 square metres, pool_width 7 m, pool_depth 3.5 m. Do not add any other outdoor features. Do not add a basement.

Ground-floor rooms (the complete house):
- Grand Living Lounge (id living, kind living) — target_area about 32 m², zone front, furniture: sofa, table, chair.
- Dining Hall (id dining, kind dining) — target_area about 18 m², zone front, furniture: table, chair, chair.
- Main Kitchen (id kitchen, kind kitchen) — target_area about 15 m², zone front, furniture: kitchen, table.
- Master Bedroom (id master_bed, kind bedroom) — target_area about 18 m², zone rear, furniture: bed, wardrobe.
- Master Bathroom (id master_bath, kind bathroom) — target_area about 7 m², zone rear, attached_to exact bedroom id "master_bed", furniture: toilet, basin, shower.
- Bedroom 2 (id bed2, kind bedroom) — target_area about 14 m², zone rear, furniture: bed, wardrobe.
- Bedroom 3 (id bed3, kind bedroom) — target_area about 12 m², zone rear, furniture: bed, wardrobe.
- Shared Bathroom (id shared_bath, kind bathroom) — target_area about 5 m², zone any, not attached, furniture: toilet, basin, shower.
- Guest Bathroom (id guest_bath, kind bathroom) — target_area about 4.5 m², zone front, not attached, furniture: toilet, basin.
- Home Office (id office, kind office) — target_area about 11 m², zone rear, furniture: table, chair, wardrobe.
- Home Gym (id gym, kind gym) — target_area about 18 m², zone front, furniture: treadmill, exercise_bike, weight_rack, bench.
- Store (id store, kind storage) — target_area about 6 m², zone rear, furniture: wardrobe, box.
- Utility Room (id utility, kind utility) — target_area about 6 m², zone rear, furniture: box, cylinder.

Do not add any other rooms, do not add a garage room, foyer, corridor, staircase room, upper floor, or separate circulation room; the local engine adds necessary circulation and openings automatically. Treat target areas as preferences; the local planner may adjust exact room dimensions and positions to fit while preserving every listed room, the parking spaces, the park/lawn and the pool. Do not specify coordinates, wall positions, door positions or window positions; the local engine calculates openings and furniture placement. Do not ask for more measurements and do not refuse: make reasonable estimates and list brief assumptions. Generate the complete semantic design brief so the app can create the 2D floor map and furnished 3D visualization.
```

## Notes

- Size reduced from the earlier `18 × 18 m`, 3-storey version to a `16 × 18 m`, single-storey bungalow so Blender has much less geometry to build.
- Room program: 3 bedrooms total (Master Bedroom, Bedroom 2, Bedroom 3) plus master bathroom, shared bathroom and guest bathroom, living lounge, dining hall, main kitchen, office, gym, store and utility.
- Parking is represented as 4 site parking bays by the local planner, not an enclosed garage room.
- Exact architectural coordinates, custom staircase shapes and pitched roofs are not supported by this text flow; it uses a flat-roofed rectangle and locally generated circulation/openings.
- `server.py` build timeout minimum is set to 6 minutes (`360 s`) so the single-storey build has the full 6-minute window.
