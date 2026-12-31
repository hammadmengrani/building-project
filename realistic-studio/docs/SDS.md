# Software Design Specification

## FORM / Architectural Studio

**Project:** Building Project
**Version:** 1.0
**Prepared by:** [Project team / author]
**Supervisor:** [Supervisor name]
**Date:** [Submission date]

> This document describes the implemented prototype. Its outputs are visualization concepts, not construction-ready or professionally certified plans.

# 1. Introduction

## 1.1 Purpose

This SDS summarizes the system architecture, components, data, interfaces, user interface, and design decisions for project reviewers and maintainers.

## 1.2 Scope

FORM / Architectural Studio is a local web application for creating and editing 3D building concepts. A guided form or custom prompt is interpreted by one Groq request. Local Python code plans and validates room geometry; Blender generates 3D models and optional renders. The browser uses HTML, CSS, JavaScript, and Three.js.

The guided dimensions describe the building footprint (outer width and depth), not the plot. The application does not guarantee plot setbacks, building-code compliance, structural safety, or construction suitability.

## 1.3 Definitions and abbreviations

| Term | Meaning |
|---|---|
| API | Application Programming Interface |
| Blender | 3D modeling and rendering application used for output generation |
| Building footprint | Building's outer width and depth |
| GLB | Binary glTF 3D model format |
| Groq / LLM | Provider / Large Language Model used to interpret prompts |
| PBR | Physically Based Rendering |
| Plot | Land parcel; not the guided building footprint |
| SDS | Software Design Specification |
| Three.js | JavaScript library used for the browser 3D viewport |

## 1.4 References

- Project README: `realistic-studio/README.md`
- Application code: `server.py`, `one_shot.py`, `intent.py`, `planner.py`, `building_plan.py`, `schema.py`, `geometry.py`, and `scripts/`
- Python: https://docs.python.org/3/
- Pydantic: https://docs.pydantic.dev/
- Blender: https://docs.blender.org/manual/
- Three.js: https://threejs.org/docs/
- Groq: https://console.groq.com/docs/

## 1.5 Document overview

Section 2 describes architecture and data; Section 3 describes components; Section 4 covers the interface; Sections 5–6 cover reuse and design decisions; Section 7 provides pseudocode; Section 8 contains examples and test notes.

# 2. System architecture description

## 2.1 Overview

The browser sends JSON requests to a local Python server. For design requests, the server obtains a semantic brief from Groq once; the local planner assigns geometry and validates it. Blender then generates GLB/Blend output and, when requested, a Cycles render. Local build and render requests do not call Groq.

```mermaid
flowchart LR
    U[User] --> UI[Browser UI / Three.js]
    UI --> S[Python server and job manager]
    S -->|design only: one request| G[Groq]
    G --> I[Validated intent]
    I --> P[Local planner and geometry validation]
    UI -->|build / render| P
    P --> B[Blender]
    B --> O[GLB / Blend / optional PNG]
    O --> UI
```

## 2.2 General constraints

- Requires Python dependencies, Blender on `PATH` for generation, a WebGL-capable browser, and writable output storage.
- Provider settings are read server-side from environment files; credentials must not be added to source code or documentation.
- API uses local HTTP and JSON. POST requests require `X-Studio-Token`; request bodies are limited to 2 MB and prompts to 10,000 characters.
- Building dimensions and source geometry use metres. The browser viewport uses Y-up; Blender/source data uses Z-up.
- The planner supports axis-aligned rectangular rooms and rectangular, L-shaped, and U-shaped plans.
- Jobs are held in memory; one job may run at a time. Server restart clears job status.
- Groq retries are disabled. A local planning failure does not trigger another provider request.
- Blender build timeout is at least 240 seconds; render timeout is 1,200 seconds.
- The default server binds to `127.0.0.1`. Its session token is for a local prototype, not production authentication.

## 2.3 Data design

There is no database. Job status is stored in the in-memory `JOBS` dictionary; generated files are stored under `realistic-studio/output/<job-id>/`.

| Data | Format and location |
|---|---|
| Prompt and provider response | JSON request; `response.json` for design jobs |
| Scene and edits | Validated JSON in `scene.json` and `edits.json` |
| Job status | In-memory Python dictionary |
| 3D models / project / image | GLB, `.blend`, and optional PNG in the job folder |
| Diagnostics | `blender.log` in the job folder |

`DesignBrief` and `RoomIntent` represent semantic user requirements; `Scene` represents validated geometry, rooms, openings, furniture, floors, materials, and optional site data. The provider does not supply room coordinates; the local planner calculates them.

## 2.4 Program structure

| Module | Responsibility |
|---|---|
| `static/index.html`, `style.css`, `app.js` | Form, viewport, editing, API calls, polling, save/open/export |
| `server.py` | HTTP endpoints, validation, jobs, files, Blender subprocess |
| `one_shot.py`, `intent.py` | One-call provider adapter and brief validation |
| `planner.py`, `building_plan.py` | Room layout, circulation, multi-storey assembly, site |
| `schema.py`, `geometry.py` | Scene contracts and geometric validation |
| `scripts/` | Blender architecture, materials, furniture, rendering, and export |

## 2.5 Alternatives considered

- **Provider-generated coordinates:** Not used because free-form coordinates can overlap or fail geometry checks; coordinates are assigned locally.
- **Automatic retries:** Not used to avoid repeat quota use for local planning errors; users can revise and submit again.
- **Cloud geometry service or static-only UI:** Not selected; local hosting keeps credentials server-side and runs Blender on the same machine.
- **Full BIM/engineering system:** Out of scope; the application creates visualization concepts, not certified engineering plans.

# 3. Detailed description of components

Each component below follows the template fields: Identification, Type, Purpose, Function, Subordinates, Dependencies, Interfaces, Resources, Processing, and Data.

## 3.1 Browser application

- **Identification:** `static/index.html`, `static/style.css`, `static/app.js`.
- **Type:** Browser UI and client-side application.
- **Purpose:** Collect a brief, display the scene, and let users inspect, edit, save, and export it.
- **Function:** Provides guided/custom prompts, job status, Three.js views, object transforms, project files, GLB export, and render requests.
- **Subordinates:** Brief form, viewport, outliner, properties panel, notifications, and project controls.
- **Dependencies:** Local API, browser WebGL, Three.js, and generated files.
- **Interfaces:** `GET /api/config`, `GET /api/jobs/{id}`, `POST /api/design`, `/api/build`, `/api/render`, and `/output/...`.
- **Resources:** Browser memory and GPU; Three.js libraries are served locally.
- **Processing:** Validate input → submit → poll job → load GLB → apply visual edits and export as requested.
- **Data:** Current prompt, scene, selection, edits, camera, and undo/redo history; saved project JSON contains scene and edits.

## 3.2 HTTP server and job manager

- **Identification:** `server.py`.
- **Type:** Python HTTP API, job manager, and Blender subprocess coordinator.
- **Purpose:** Serve the UI, validate requests, manage jobs, and run design/build/render work.
- **Function:** Routes API/static requests, checks scenes and edits, writes job files, and reports results/errors.
- **Subordinates:** `Handler`, `checked_scene()`, `checked_edits()`, `run_job()`, `JOBS`, and worker synchronization.
- **Dependencies:** Python standard library, scene/geometry modules, `one_shot.py`, environment configuration, and Blender.
- **Interfaces:** Config/demo/example/job GET routes; design/build/render POST routes; output-file GET route. POST requests require the session token. Typical responses include 202 accepted, 400 invalid input, 403 invalid token, and 409 busy.
- **Resources:** Python process, writable output folder, Groq access for design, Blender for generation.
- **Processing:** Validate request → reject busy job → create job → run one worker → store artifacts and status.
- **Data:** Job state is transient in memory; artifacts persist in `output/<job-id>/`.

## 3.3 AI brief interpreter and intent contract

- **Identification:** `one_shot.py`, `intent.py`.
- **Type:** Provider adapter and Pydantic semantic data contract.
- **Purpose:** Convert text into validated design intent without provider-generated geometry or code.
- **Function:** Sends a JSON-mode Groq completion, validates it, and invokes local compilation when ready.
- **Subordinates:** `BriefResponse`, `DesignBrief`, `RoomIntent`, request/schema construction, normalization, and compilation call.
- **Dependencies:** Groq SDK, Pydantic, scene schema, and local planner.
- **Interfaces:** Input: prompt, optional previous scene, provider configuration. Output: `DesignResult` with readiness, message, assumptions, and optional scene. Automatic retries are disabled.
- **Resources:** Groq access and quota for new designs; local build/render needs no provider request.
- **Processing:** Bound token budget → send one completion → reject incomplete/invalid response → compile locally or return an error.
- **Data:** Dimensions, room programs, area/width intent, shape, floors, materials, colors, and site preferences; no room coordinates.

## 3.4 Local planner and geometry validation

- **Identification:** `planner.py`, `building_plan.py`, `geometry.py`.
- **Type:** Deterministic Python planning and validation modules.
- **Purpose:** Generate room layouts and reject invalid geometry before Blender runs.
- **Function:** Searches bounded partitions, allocates room spans, adds circulation/openings/furniture, assembles floors, and validates bounds, overlaps, access, and clearances.
- **Subordinates:** Partition candidates, room/opening builders, furniture placement, multi-floor assembly, and validators.
- **Dependencies:** Intent and scene models; no Groq or Blender dependency.
- **Interfaces:** Input: validated brief and optional previous scene. Output: validated scene or `PlanningError`.
- **Resources:** Local CPU and memory; candidate search is bounded.
- **Processing:** Group rooms → generate candidates → allocate spans → add doors/windows/furniture → validate → return a layout or planning error.
- **Data:** Geometry uses metres. Target areas may be preferences; explicit minimums can make a brief infeasible.
- **Known limitation:** The multi-storey planner places a fixed stair core at the corner, 3.6 × 5.4 m (5.4 m wide with a lift), with a lobby in the remaining core-depth strip. It is not a centered, user-configurable core. The specified 10 × 11 m, two-storey, three-bedroom-per-floor case has reproduced a local planning failure; changing prompt wording alone cannot remove this layout limitation.

## 3.5 Blender generation and export

- **Identification:** `scripts/building.py` and helper modules in `scripts/`.
- **Type:** Blender Python scene-generation pipeline.
- **Purpose:** Turn validated scene JSON into 3D views, project files, and optional renders.
- **Function:** Builds architecture, rooms, openings, furniture, materials, and optional illustrative site/service details; exports GLBs and a packed `.blend`.
- **Subordinates:** Facade, site, interior, materials, furniture, services, and construction helpers.
- **Dependencies:** Blender `bpy`/`mathutils`, scene JSON, edits, and optional textures.
- **Interfaces:** Invoked by the server as a background Blender process; writes output files and `blender.log`.
- **Resources:** Blender CPU/memory, optional render resources, and disk storage.
- **Processing:** Read and validate scene → create geometry/materials → apply edits → export models/project → optionally render PNG.
- **Data:** Reads canonical scene and entity edits; outputs geometry and images. Visual edits do not recalculate room topology.

# 4. User Interface Design

## 4.1 Overview

The UI has a brief panel, central 3D viewport, and properties/output panel. It supports guided and custom requests, scene inspection, visual editing, and artifact export.

## 4.2 Interface design rules

- Clearly label building footprint dimensions and units; distinguish footprint from plot.
- Separate guided input from custom prompts and expose job/error status.
- Keep provider credentials server-side.
- Identify generated plans as concept visualizations, not engineering approval.

## 4.3 GUI components

| Region | Main contents |
|---|---|
| Header | Project title, save/open, render |
| Brief panel | Guided requirements, custom prompt, examples, outliner |
| Viewport | Exterior/interior/cutaway, floor, shading, camera, transform controls |
| Properties panel | Selection transforms, colors, view settings, services, exports |
| Dialogs | Render preview/download and project-file selection |

## 4.4 User interaction

Users enter outer building dimensions, storeys, room counts, and preferences, then submit. The viewport supports orbit/pan/zoom, object selection, and G/R/S move/rotate/scale shortcuts; Q selects, F frames, Escape deselects. Users can save/open project JSON, export GLB or `.blend`, capture a viewport image, and request a Cycles render. Example screenshots: `preview-normal-view.jpg`, `preview-wireframe.png`, and `preview-services.jpg`.

# 5.0 Reuse and relationships to other products

## 5.1 Reuse in product design

The project builds on Blender, GLB/glTF, Three.js, Pydantic, and Groq rather than implementing a renderer, model format, or provider protocol.

## 5.2 Reuse in implementation

Blender supplies geometry/rendering APIs; Three.js supplies viewport and GLB loading; Pydantic validates contracts; Groq SDK handles provider requests; Python standard-library modules support HTTP, files, threads, and subprocesses. No external house-layout solver is used.

## 5.3 Relationship to other products

The repository also contains a separate `form-mobile` project. This SDS covers only `realistic-studio`. GLB, PNG, and `.blend` outputs are usable in compatible tools but do not guarantee professional BIM interoperability.

# 6.0 Design decisions and tradeoffs

| Decision | Reason and tradeoff |
|---|---|
| Semantic AI output; local geometry | Easier to validate; bounded planner may reject feasible human designs. |
| One provider request, no retries | Predictable quota use; user must resubmit after errors. |
| In-memory, single-worker jobs | Simple local operation; not durable or designed for concurrent users. |
| Plain JavaScript and Three.js | Lightweight local UI; state is managed in application code. |
| Blender for generation | Reuses mature modeling/rendering tools; requires Blender installed. |
| Visualization, not BIM certification | Keeps scope achievable; outputs must not be treated as approved construction documents. |

# 7.0 Pseudocode for components

## 7.1 Design request

```text
validate request
create job and acquire single worker
send one Groq request; validate semantic response
if not ready: return message
compile and validate scene locally
run Blender; store artifacts or report failure
```

## 7.2 Local room planning

```text
group related rooms and generate bounded partitions
for each candidate:
    allocate room spans and add circulation/openings/furniture
    if geometry validation passes: return scene
raise PlanningError
```

## 7.3 Multi-storey assembly

```text
reserve aligned stair/lobby core when floors > 1
plan each distinct floor program and assemble floors
validate complete building; return scene or error
```

## 7.4 Blender build and render

```text
read and validate scene and edits
create geometry and materials; apply visual edits
export GLB views and packed Blender project
if requested: render PNG
```

# 8.0 Appendices

## Appendix A — Example planner input

Example test case (not a guaranteed design): 10 × 12 m building footprint, two floors, two bedrooms, two shared bathrooms, and one kitchen per floor. A live Groq interpretation can differ.

## Appendix B — Known limitation

The 10 × 11 m two-storey brief with three bedrooms, kitchen, shared bathroom, and minimum room dimensions per floor fails in the current local planner. The fixed corner stair core limits the available room envelope; no extra Groq request is made after this local failure.

## Appendix C — Verification

Run offline tests from `realistic-studio`:

```powershell
..\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_*.py" -v
node --check static\app.js
```

`tests/api_smoke.py` requires a running server and Blender. `tests/live_groq.py` contacts Groq and consumes quota.

## Appendix D — Output files

`response.json` (provider result), `scene.json` (validated scene), `edits.json` (visual overrides), GLB views, `design.blend`, optional `render.png`, and `blender.log`.

## Appendix E — Security reminder

Never include `.env` values, API keys, or session tokens in documentation or screenshots. Keep the prototype bound to localhost unless production security controls are added.
