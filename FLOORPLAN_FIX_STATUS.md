# Floor Plan Fix — Status & Remaining Work

## Aap ne jo problems batayi thin
- 2D floor map par rooms overlap ho rahe the (khaas kar **R04 Lounge + hall** aur **R07 Kitchen**).
- **R04** asal mein plus-shape (13-point polygon) hai, lekin bounding box banane ki wajah se R01/R02/R05/R06 par overlap ho raha tha.
- **R07** asal mein L-shape (7-point polygon) hai, lekin bounding box + chhota stub ki wajah se geometry galat aa rahi thi.
- OCR ne **LOUNGE**, **KITCHEN**, aur **BEDROOM 2 (11' x 12')** miss kiye the; dimensions mein `oxen 2:` jaisa garbage aa raha tha.
- Groq text-only model image nahi dekh sakta, is liye missing labels ko khud infer nahi kar sakta tha.
- `floorplan_scene.py` room geometry ke liye raster box ke bajaye OCR `written_size` use kar raha tha, jis se walls/doors match nahi karte the.
- Doors/windows ki positions stale/galat aa rahi thin:
  - D01 false interior door (R04 ke andar).
  - W05 false interior window.
  - D04 exterior entrance, D09 bhi exterior door.
  - W04/W05 kabhi overlap karte the.
  - Kuch doors corners ke qareeb thin.
- Multiple exterior doors ko entrance mark kar diya ja raha tha; sirf ek entrance hona chahiye.
- 2D floor map par **title** aur **room labels** edit karne ka option nahi tha.
- Kuch rooms unreachable aa rahe the (door connectivity issues).

## Jo kaam pehle ho chuka hai
- Raster2Seq Docker pipeline + OCR integration (`raster2seq_processor.py`, `ocr_extract.py`, `docker-compose.yml`).
- `floorplan_raster.py` banaya gaya:
  - Raster2Seq geometry + local OCR se `FloorPlanAnalysis` packet.
  - Text-only Groq semantic labeling call with cache, cooldown, deterministic local fallback.
  - Server `/api/floorplan` + `/api/raster2seq` wiring.
  - `StudioApp.tsx` se floorplan job ko raster packet.
- Pixel origin/scaling fixes aur scaled drawing bounds fallback.
- Stale OCR cleanup in `run_ocr_docker` and `run_pipeline`.
- `realistic-studio/.gitignore` mein `/cache/` add.
- Existing tests add/update kiye gaye; pehle 94 backend tests pass the; frontend `tsc` + ESLint pass the.
- `raster2seq_processor.py` mein `polygon_px` (rooms) aur `segment_px` (doors/windows) add kiya gaya (compile verified).
- **OCR script (`ocr_extract.py`) upgrade kiya gaya (latest kaam):**
  - Multi-pass Tesseract: full image gray/binary psm 11/6 + overlapping binary tiles psm 11.
  - Room label crops par focused OCR (gray psm 6 + binary psm 11).
  - Wide/noisy lines filter.
  - Latest uploaded image par test mein recover hua:
    - `LOUNGE` + `12' x 12'`
    - `KITCHEN` + `9x 10'`
    - `BEDROOM 1` + `12' x 12'`
    - `BEDROOM 2` + `11° x 12"`
    - `BATHROOM 6' x 8'`, `STORE 6' x 6'`, `DRAWING ROOM 12' x 14'`

## Jo kaam abhi baqi hai
1. **`floorplan_raster.py` geometry rewrite / patch:**
   - `polygon_px` se orthogonal polygon decomposition (unique X/Y grid + rectangle merge).
   - R04 ko rectangles mein split karna:
     - main lounge
     - top hall arm
     - bottom hall arm
     - chhote same-parent parts ko expand karna taake min room dimension (~1.60m) satisfy ho.
   - R07 ka chhota stub drop karna aur L-shape ko clean rectangle banana.
   - Near edges/gaps (`~<=0.30m`) snap karna taake shared walls align hon.
   - Min dimension rule enforce karna.
   - Doors/windows matching:
     - `segment_px` orientation use karna.
     - False interior D01 / W05 drop.
     - Openings ko nearest valid room boundary par map karna.
     - Corner `0.12m` margin ke liye position clamp karna.
     - Door/window overlap dedupe/drop.
   - R04 split parts ke liye synthetic doors:
     - Main Lounge ↔ Top Hall
     - Main Lounge ↔ Bottom Hall
   - Sirf ek entrance rakhna (southmost D04); D09 ko window convert karna (agar fit ho).
   - Role fallback labels:
     - `circulation_candidate` → Hall / Lounge
     - `service_candidate` → Kitchen / Utility
   - `_merge_semantics` mein Groq ke `"Unlabeled room"` ko local fallback se overwrite na hone dena.
   - Prompt update karna taake Groq local fallback labels respect kare.

2. **`floorplan.py` / `schema.py` / `floorplan_scene.py`:**
   - `FloorPlanDoor` mein optional `entrance: bool | None` add.
   - `Scene` mein optional `title: str | None` add (max 120 chars).
   - `floorplan_scene.py`:
     - Room geometry **box dimensions se** banao, `written_size` sirf metadata rahe.
     - "printed size missing" warnings remove karo.
     - Sirf chosen exterior door ko `entrance=True` karo; baqi exterior doors non-entrance.
   - Existing tests update karna (printed-size expectations change hongi).

3. **Frontend (2D floor map editing):**
   - `my-building-project/lib/studio/types.ts` mein `Scene.title?: string`.
   - `FloorplanPanel.tsx`:
     - Floor map title editable input/overlay.
     - Room click select karke room name edit karne ka input.
     - Blur/change par `onSceneChange`, `onDirty`, `onValidate` call.
     - Existing furniture drag/rotate behavior preserve rahe.

4. **Tests / Verification:**
   - Uploaded plan ke liye regression test add karna:
     - 9 rooms with labels: Bedroom 1, Bedroom 2, Bathroom, Lounge, Kitchen, Store, Drawing Room + hall splits.
     - No room overlaps.
     - No opening overlaps.
     - All rooms reachable from single entrance.
     - Valid `Scene` from `scene_from_floorplan`.
   - Backend: `venv/bin/python -m unittest` (pytest installed nahi hai).
   - Frontend: `npx tsc --noEmit` + ESLint.
   - Docker OCR test:
     ```bash
     docker compose run --rm -T --no-deps --entrypoint python raster2seq \
       /app/ocr_extract.py \
       --image /app/Raster2Seq/data/custom_test/image.png \
       --out /app/Raster2Seq/pred_outputs/custom_cpu/cubicasa5k/jsons/ocr.json
     ```

## Important files
- `realistic-studio/floorplan_raster.py` — geometry + OCR → FloorPlanAnalysis (main pending work).
- `realistic-studio/floorplan_scene.py` — FloorPlanAnalysis → Scene (box-authoritative geometry).
- `realistic-studio/floorplan.py` — FloorPlan models (`FloorPlanDoor.entrance`).
- `realistic-studio/schema.py` — Strict Scene schema (`Scene.title`).
- `realistic-studio/geometry.py` — validation constraints (min dimension 1.58m, door 0.9m, window 1.2m, corner margin 0.12m).
- `realistic-studio/raster2seq_processor.py` — Raster2Seq normalization; `polygon_px` / `segment_px` added.
- `raster2seq-docker/ocr_extract.py` — multi-pass OCR updated & tested.
- `my-building-project/components/studio/FloorplanPanel.tsx` — 2D map UI (title/label editing pending).
- `my-building-project/lib/studio/types.ts` — frontend Scene type.
- `realistic-studio/tests/test_floorplan_raster.py` — raster/OCR tests.
- `realistic-studio/tests/test_floorplan.py` — floorplan/scene tests.

## Current state / notes
- Latest uploaded job data:
  - `realistic-studio/output/8bb74b1252c844ab89b37d3b9acdbc04/raster2seq-architectural.json`
  - `realistic-studio/output/55b0bd71a190454a968be729a73eb6f0/floorplan.json`
- Tracked Raster2Seq input/output files upload ki wajah se modified hain; final tak restore/fixture handle karna hai.
- Latest code edits ke baad full backend/frontend test run abhi pending hai (OCR script test ho chuka hai).
