# FORM / Architectural Studio — Presentation Content

> Slide-by-slide content for a 10-slide presentation. Copy each slide into PowerPoint or Google Slides.
> This describes the current prototype, not construction-ready or professionally certified plans.

---

## Slide 1 — Title

### FORM / Architectural Studio
**AI-assisted house design with local planning and 3D visualization**

- Project: Building Project
- Presenter: [Your name]
- Date: [Presentation date]

**Visual:** `../preview-normal-view.jpg`

**Speaker notes:** FORM turns a house brief into a structured design, plans geometry locally, and builds an editable 3D visualization.

---

## Slide 2 — Problem and project goals

### From a house idea to an inspectable 3D concept

- Room counts, dimensions, and layout constraints can be difficult to express.
- Long natural-language prompts can be ambiguous.
- A visual design is less useful if rooms overlap or cannot be accessed.
- Provide both a guided brief form and an advanced custom prompt.
- Use one Groq request for brief interpretation; plan and validate geometry locally.
- Build, inspect, edit, and export a 3D result.

**Speaker notes:** The system separates understanding design intent from calculating floor-plan geometry. Local layout failures do not trigger automatic Groq retries.

---

## Slide 3 — User input

### Guided brief and custom prompt

**Guided form**
- Building width and depth (outer footprint, including exterior walls), units, and floor count.
- Same room program on each floor, or separate ground and upper-floor programs.
- Exact counts for bedrooms, shared bathrooms, kitchens, living rooms, dining rooms, and offices.
- Typical/flexible sizing, optional requirements, building shape, lift, and appearance.

**Custom prompt**
- User writes and submits the prompt directly.
- Guided sizing defaults are not added to the custom text.
- Both modes use the same schema, local planner, and geometry checks.

**Speaker notes:** Guided dimensions describe the building, not the plot. Plot setbacks and site fit are not automatically verified.

---

## Slide 4 — End-to-end architecture

### How a brief becomes a 3D model

1. Browser collects guided answers or custom prompt.
2. Python server creates and tracks a job.
3. Groq returns a structured semantic brief, not room coordinates.
4. Pydantic validates brief data.
5. Local planner lays out rooms, circulation, openings, and furniture.
6. Geometry validator checks the scene.
7. Blender builds and exports the model.
8. Three.js displays it in the browser.

```text
User → HTML/CSS/JavaScript + Three.js → Python server
     → one Groq interpretation → Pydantic
     → local planner → geometry validation
     → Blender → GLB / .blend / optional Cycles render
     → interactive viewport
```

**Speaker notes:** Rebuilding or rendering an existing scene is local and does not require Groq.

---

## Slide 5 — Code structure

### Main project components

| Area | Main files | Responsibility |
|---|---|---|
| Browser UI | `static/index.html`, `style.css`, `app.js` | Form, prompt composition, viewport, project controls |
| API and jobs | `server.py` | Routes, job status, validation, Blender process |
| AI request | `one_shot.py` | One Groq call and brief processing |
| Intent schema | `intent.py` | Pydantic models for rooms and requirements |
| Planning | `planner.py`, `building_plan.py` | Room geometry, floors, stairs/lobby, site |
| Scene checks | `schema.py`, `geometry.py` | Scene contract and spatial validation |
| 3D generation | `scripts/` | Blender building, facade, interior, materials, concepts |
| Examples and tests | `assets/`, `tests/` | Sample scenes, fixtures, automated checks |

**Speaker notes:** Frontend is plain HTML/CSS/JavaScript with Three.js; it is not React.

---

## Slide 6 — 3D workspace and editing

### Inspect, refine, and export

- Exterior, roof-off interior, and cutaway views.
- Wireframe, solid, material, and rendered viewport modes.
- Orbit, pan, zoom, framing, and camera shortcuts.
- Select objects and move, rotate, scale, or recolor them.
- Snap controls, undo/redo, and project JSON save/open.
- Export GLB, packed Blender project, viewport screenshot, and Cycles render.

**Visual:** `../preview-normal-view.jpg` or `../preview-wireframe.png`

**Speaker notes:** Object edits are visualization changes; they do not recalculate or certify room boundaries or structural design.

---

## Slide 7 — Generated details and concept layers

### More than room boxes

- Parametric facade details, windows, doors, roof, steps, and landscape.
- Procedural furniture, interior detailing, and PBR material families.
- Optional electrical, plumbing, and construction concept overlays.
- Concept reports can be downloaded from the UI.

**Visual:** `../preview-services.jpg`, captioned **“Concept visualization—not engineering design.”**

**Speaker notes:** Service/construction layers are illustrative, not verified for code compliance, circuit/pipe sizing, structural loads, or construction.

---

## Slide 8 — Validation and testing

### Checks before Blender builds

- Browser validates dimensions, units, and room counts.
- Pydantic validates brief and scene types, ranges, and references.
- Geometry checks room bounds, overlaps, openings, access, and furniture clearances.
- Invalid or infeasible layouts are returned as errors.
- Offline tests cover planner, schemas, geometry, and simulated provider behavior.

**Speaker notes:** Passing software checks is not professional approval or proof every natural-language requirement was met. `tests/live_groq.py` makes a real provider request and uses quota.

---

## Slide 9 — Known limitation and responsible use

### Compact multi-storey layouts

**Example that currently fails:** 10 m × 11 m building footprint, two floors, each floor with 3 bedrooms, 1 kitchen, 1 shared bathroom, and a central stair/corridor.

- Multi-storey planner reserves a fixed 3.6 m × 5.4 m stair core at a corner, plus a lobby.
- The core is not guaranteed centered or equal to the requested 12 m².
- Current room-allocation candidates cannot fit this exact room program and its minimum dimensions.
- A local planning failure does not trigger an extra Groq request.

**Scope:** No architectural, structural, MEP, fire-safety, accessibility, code-compliance, or plot-setback certification. A qualified professional should review designs before real-world use.

**Speaker notes:** This is a planner limitation; adding more prompt wording alone cannot guarantee a layout fit.

---

## Slide 10 — Demo, next steps, and close

### Current result and opportunities

**Suggested demo**
1. Load the labelled example without a Groq request.
2. Show exterior, interior, and cutaway views.
3. Demonstrate a simple object edit and export.
4. Explain guided dimensions, custom prompts, and infeasible-layout errors.

**Possible next steps**
- Make multi-floor core placement configurable.
- Improve constrained room allocation and feasibility feedback.
- Check requested room counts/sizes against compiled geometry.
- Add site-fit inputs only alongside real plot-fit checks.
- Add browser and end-to-end regression tests.

**Closing:** FORM / Architectural Studio — AI-assisted briefs · Local geometry planning · Blender visualization

**References:** `../README.md` · `SDS.md` · `../server.py` · `../planner.py` · `../building_plan.py` · `../geometry.py` · `../scripts/building.py` · `../tests/`

**Security:** Never include `.env` files, API keys, access tokens, or private credentials in slides, screenshots, source control, or recordings.
