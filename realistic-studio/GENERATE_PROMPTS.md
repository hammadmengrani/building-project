# Building Generation Prompts

Copy **one** prompt at a time into the custom prompt box and click **Generate with Groq**. Wait 20-30 seconds between requests so the Groq token-per-minute limit does not reject the next request.

All prompts below stay inside the supported geometry: rectangular rooms, flat roofs, and the supported L/U courtyard shapes. Room coordinates, openings, furniture positions, stairs and validation are calculated locally after the brief is generated.

## 1. Single-storey L-shaped courtyard house

```text
Create a completely NEW single-storey L-shaped courtyard house.

Use a 14 m wide × 12 m deep design envelope, front road at y=0. The left wing extends towards the rear; the front wing extends to the right. Leave a rectangular courtyard gap at the rear-right so the building has a clearly visible L-shaped outline. Do not fill this courtyard with rooms or roof.

Include exactly 2 bedrooms, 1 shared bathroom, a living/dining room, a kitchen and connected circulation. Put the entrance near the front-left, bedrooms in the quieter rear part, and living/dining towards the front. Every room must be reachable through actual doors or portals. Provide exterior bedroom windows and courtyard-facing windows where possible. Keep furniture inside rooms and clear of door approaches.

Use sage-green plaster walls (RGB 0.18, 0.31, 0.25), terracotta accents (RGB 0.66, 0.23, 0.12), charcoal flat roofs (RGB 0.09, 0.10, 0.11), warm timber bedroom floors and pale stone-colored living floors. Use rust and cream furniture colors.

Generate new room coordinates, openings and furniture placement. Do not reuse the example's 12 × 12 m square plan, central entrance or beige palette. Return a complete valid furnished scene.
```

## 2. Single-storey rectangular modern family home

```text
Create a NEW single-storey rectangular family house, 15 m wide × 12 m deep, with a flat roof.

Include exactly 3 bedrooms, 2 shared bathrooms, a living/dining room, a kitchen and connected circulation. Do not add attached bathrooms. Put the entrance at the front-center. Keep bedrooms towards the rear and the living/dining and kitchen towards the front. Every room must be reachable through real doors and have suitable exterior windows.

Use a modern interior style with simple low-profile furniture. Exterior walls: warm ivory plaster (RGB 0.90, 0.86, 0.76). Accents: deep teal (RGB 0.08, 0.28, 0.30). Roof: charcoal grey (RGB 0.12, 0.13, 0.14). Living floor: pale ceramic. Bedroom floors: warm oak timber. Use cream and muted teal furniture.

Return a complete valid furnished scene. Do not reuse the example layout or palette.
```

## 3. Two-storey rectangular family home

```text
Create a NEW two-storey rectangular family house, 12 m wide × 14 m deep, with a flat roof.

Ground floor: living/dining room, kitchen, exactly 1 bedroom and 1 shared bathroom.
Upper floor: exactly 3 bedrooms, 1 shared bathroom and 1 office room.
Do not add attached bathrooms. The local engine will add the aligned stairs and circulation, so do not add staircase rooms yourself.

Use a modern interior style with light oak and warm neutral finishes. Exterior walls: soft off-white plaster (RGB 0.88, 0.86, 0.82). Accents: dark bronze (RGB 0.24, 0.18, 0.12). Roof: dark graphite (RGB 0.10, 0.11, 0.12). Living floor: pale stone. Bedroom floors: warm oak timber. Use charcoal and cream furniture colors.

Return a complete valid furnished scene with both floors populated.
```

## 4. Single-storey U-shaped courtyard villa

```text
Create a NEW single-storey U-shaped courtyard villa, 22 m wide × 18 m deep, with a flat roof.
Leave the central rear courtyard open and uncovered. Do not put rooms or roof in the courtyard.

Include exactly 3 bedrooms, 2 shared bathrooms, a living/dining room, a kitchen and connected circulation. Do not add attached bathrooms. The entrance should face the front courtyard side. Every room must have usable door access and suitable exterior or courtyard-facing windows.

Use a coastal interior style for the bedrooms with light oak furniture and cream linen upholstery. Use an industrial style for the living/dining room with dark metal furniture frames and burnt-orange leather upholstery. Exterior walls: muted dusty-blue plaster (RGB 0.55, 0.64, 0.70). Accents: warm copper (RGB 0.65, 0.30, 0.13). Roof: dark charcoal (RGB 0.09, 0.10, 0.11). Bedroom floors: oak timber. Living floor: pale grey ceramic.

Return a complete valid furnished scene. Keep the U shape clearly visible from above.
```
