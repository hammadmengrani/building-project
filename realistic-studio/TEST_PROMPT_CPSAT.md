# Test prompt — CP-SAT Template-Free Layout + Adjacencies + MEP

Paste the prompt below into the FORM AI chat. No floor-plan image is attached. This tests:
1. Template-free **CP-SAT room solver** (no forced 1.8m spine corridor or stretched 50 m² lounge)
2. Lightweight architectural intent (`adjacencies` & `separations`)
3. New components (`tv`, `media_console`, `ac_unit`, `ceiling_fan`, `fridge`, `stove`, `washer`)
4. Enhanced electrical (6 circuits) & plumbing (UGWT, pump, OHT, geyser, floor drains)

```text
Design a single-storey 33 × 40 ft (10.0 × 12.2 m) modern rectangular residential house on a 33 × 40 ft plot. Use a flat roof and front-center entrance. North is at the top. No floor-plan image is attached; work from the requirements below.

Include these 5 rooms (keep room sizes balanced near their targets, do not add extra rooms or floors):
- TV Lounge — around 24 m², central hub near the front entrance, with sofa, table, media console, wall-mounted TV, split AC unit, and ceiling fan.
- Kitchen — around 12 m², attached/adjacent to the TV Lounge and separated from Master Bedroom, with kitchen unit, fridge, stove, and washer.
- Master Bedroom — around 16 m², quiet rear zone, with bed, wardrobe, wall-mounted TV, split AC unit, and ceiling fan.
- Bedroom 2 — around 13 m², rear zone, with bed, wardrobe, split AC unit, and ceiling fan.
- Bathroom — around 6.5 m², adjacent to Master Bedroom, with toilet, basin, and shower.

Intent relationships (no coordinates — let the CP-SAT solver compute optimal placement):
- Keep Kitchen adjacent to TV Lounge.
- Keep Bathroom adjacent to Master Bedroom.
- Keep Kitchen separated from Master Bedroom.

Use warm neutral plaster walls, oak timber floors in bedrooms and lounge, ceramic tile floors in kitchen and bathroom, muted walnut furniture, and modern stainless appliances. Generate the complete design brief so the app builds the 2D floor map and furnished 3D visualization with full concept electrical circuits (lighting, power, AC, TV/data, kitchen, bathroom exhaust) and plumbing layout (cold/hot/drain, UGWT, pump, overhead tank, geyser, and floor drains).
```
