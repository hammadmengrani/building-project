# Clarification Card Feature — Handoff / Implementation Plan

## Goal
Replace plain-text AI follow-up questions for missing required design details with an interactive clarification card — similar to the existing layout-suggestion card — and batch missing questions (2–3) in one API response to minimise API calls.

Example trigger:
> "Design a bright two-storey family home with a courtyard, warm timber and a rooftop terrace."

Current behaviour: backend returns `ready: false`; frontend displays plain AI text "Kya aap building ki width aur depth (metres mein) bata sakte hain?" as a normal chat message. User wants a card instead.

## Required UX
- Missing-detail card appears in chat instead of plain error/text.
- Each missing question has:
  - Clear label, e.g. **Building width (metres)**, **Building depth (metres)**.
  - Three options **A / B / C**; one option is marked **Recommended**.
  - **D · Apna jawab type karein** custom input option.
- Ask up to **2–3 missing questions together in one card/batch** (e.g. width + depth + courtyard type), not one question per API turn.
- One submit button at end of card sends all answers together.
- One follow-up API call interprets original prompt + all answers and returns the complete brief. No extra API call per option/question and no extra API call to generate option suggestions.
- Existing `LayoutSuggestions` card must remain working.

## API Call Budget
1. User sends initial prompt → one `POST /api/interpret` job → Groq returns `ready: false` + structured `questions` (up to 3).
2. User selects/type answers and submits card → one combined `POST /api/interpret` with original prompt + clarification answers → `ready: true` + brief.
- Target: 2 total AI calls instead of up to 4.
- Recommended options are generated in the same first AI response, not via a separate endpoint/call.
- Deterministic fallback questions (width/depth numeric options) if AI omits structured questions but asks about dimensions.

## Backend Changes
### `realistic-studio/intent.py`
- Add models near `BriefResponse`:
  - `ClarificationOption`: `id`/`label`, `value` (string), optional `detail`/`hint`, `recommended: bool`.
  - `ClarificationQuestion`: `id`, `label`, `question`, `kind` (`number`/`text`), optional `unit`, `options` (2–3), `allow_custom=True`.
- Add `questions: list[ClarificationQuestion]` (default empty, max 3) to `BriefResponse`.
- Update `sanitize_brief_payload` / add sanitizer for questions: convert numeric option values to strings, clamp to max 3 questions, max 3 options, ensure at most one recommended (or first is recommended).
- Update `INTENT_PROMPT`:
  - When requirements lack essential details (`ready=false`, `brief=null`), populate `questions` with 1–3 highest-impact missing details in a single response.
  - Ask width and depth together when both unknown; include units `m`.
  - Each question: exactly 3 concise options, A/Recommended is sensible default, plus custom answer allowed.
  - Do not ask non-essential style/preference questions; use defaults and disclose assumptions.
  - Keep `message` brief in Roman Urdu telling user to choose an option or type own answer.
- Consider `model_validator`: when `ready=false`, allow empty questions for backward compatibility (fallback handles it), but prompt should force them.

### `realistic-studio/one_shot.py` / `realistic-studio/server.py`
- `BriefResponse` serializes `questions` through existing job packet automatically.
- In `interpret()` after validation: if `not reply.ready` and `not reply.questions`, build fallback:
  - If message mentions width/depth → create two number questions (`width`, `depth`) in metres with options e.g. width `10/12/14` (12 recommended), depth `12/15/18` (15 recommended), custom allowed.
  - Otherwise create one custom-answer question based on message so UI still shows a card instead of plain text.
- No new endpoint required; `needs_input` job response includes `packet.questions`.

## Frontend Changes
### `my-building-project/lib/studio/types.ts`
- Add `ClarificationOption` / `ClarificationQuestion` types.
- Add `questions?: ClarificationQuestion[]` to `Packet`.
- Add chat message variant:
  ```ts
  | {
      id: number;
      role: "ai";
      kind: "clarification";
      text: string;
      questions: ClarificationQuestion[];
    }
  ```
- Maybe add `answered?: boolean` or handle active state in StudioApp.

### New `my-building-project/components/studio/ClarificationCard.tsx`
- Props: `text`, `questions`, `disabled`, `onSubmit: (answers: Record<string, string>, summary: string) => void`.
- Style should match `LayoutSuggestions.tsx` (border-line, bg-panel, rounded-xl, A recommended accent styling).
- Per question:
  - Header showing label/question and unit.
  - Option buttons A/B/C; display recommended badge on recommended option.
  - When custom option D selected, show input (`type=number` for `kind: number` + `min`, unit suffix; text otherwise).
  - Default select recommended option per question so user can submit quickly.
- Validate numeric custom values (`> 0`, finite) and require answer for every question.
- One submit button: **Jawab dein aur continue karein**.
- Disable while busy/submitted; no per-option API calls.

### `my-building-project/components/studio/ChatPanel.tsx`
- Add `onClarify: (answers, summary) => void` prop (or pass message id).
- Render `ClarificationCard` when `message.kind === "clarification"`.

### `my-building-project/components/studio/StudioApp.tsx`
- Import types/component wiring.
- In `interpretPrompt`, on `result.status === "needs_input"`:
  - Read `packet.questions`; if non-empty, add clarification message with `text` + `questions`; set phase `clarify`.
  - Fallback to old plain text only if no questions at all after server fallback.
- Add handler `submitClarification(answers, summary)`:
  - Add user bubble summarizing answers.
  - Combine original pending prompt + `Clarification:` lines (`label: value unit`), preserving previous scene.
  - Mark/remove older clarification card to prevent duplicate submission.
  - Call `interpretPrompt` **once**.
- Pass `onClarify` to `ChatPanel`.

## Tests / Verification
- Backend unit tests (`realistic-studio/tests/`):
  - `BriefResponse` accepts structured questions; sanitizer clamps counts and numeric values; recommended marker.
  - Fallback questions for missing width/depth.
  - Existing intent/room/material tests still pass.
- Frontend:
  - `npx tsc --noEmit`
  - `npx eslint components/studio/ClarificationCard.tsx components/studio/ChatPanel.tsx components/studio/StudioApp.tsx lib/studio/types.ts`
- Runtime manual:
  - Prompt: "Design a bright two-storey family home with a courtyard, warm timber and a rooftop terrace."
  - Expect clarification card (width/depth; possibly courtyard shape) with A/B/C + custom inputs.
  - Pick recommended or type custom, submit once; next request returns brief and only one follow-up API call.

## Status
- [x] Handoff document created.
- [x] Backend schema + prompt + fallback (`realistic-studio/intent.py`, `realistic-studio/one_shot.py`).
- [x] Frontend card + wiring (`ClarificationCard.tsx`, `ChatPanel.tsx`, `StudioApp.tsx`, `types.ts`).
- [x] Tests/lint/typecheck:
  - `npx tsc --noEmit` — passed.
  - `npx eslint components/studio/ClarificationCard.tsx components/studio/ChatPanel.tsx components/studio/StudioApp.tsx lib/studio/types.ts` — passed.
  - `../venv/bin/python -m unittest tests.test_clarification_questions tests.test_studio tests.test_room_intent tests.test_material_intent -v` — 34 passed.
  - Full backend discover: 102 passed, 1 pre-existing failure `test_process_real_raster2seq_image_json` because the current `raster2seq-docker/output/cubicasa5k/jsons/image.json` fixture has 23 elements/4 spaces while the old test expects 9 spaces; unrelated to clarification work.

## Verification Notes
- Manual browser/AI run not executed (Groq key/quota dependent); backend flow covered with mocked provider tests.
- After restarting backend (`./realistic-studio/run.sh --port 8504`) and frontend dev server, test with:
  > "Design a bright two-storey family home with a courtyard, warm timber and a rooftop terrace."
- Expected: clarification card with `Building width` / `Building depth` questions; A recommended values, B/C options, D custom inputs; one submit sends one combined clarification follow-up.

