# Status: what is built, what is not, and what was actually verified

Last full run: 28 Dec 2026, macOS (Apple silicon), Node 25.9, FFmpeg 9.0.2, Chrome for Playwright.

**Read this first.** This is a development snapshot from 17 Oct 2026. DEMO mode, rendering, validation, queueing, cancel/resume, import and the UI are verified for real. The Claude, OpenRouter and ElevenLabs adapters have **never been run against the real services** — they were checked with mocked HTTP and free read-only key checks (below). fal.ai image generation was exercised live for the image-model comparison (see `docs/image-model-comparison.md` and "Image models" below). See "Not verified live" below.

## Verified results

| Check | Result |
|---|---|
| Unit + integration (`npm test`) | **196 passed**, 12 files, ~30 s, isolated temp data dir (never touches your real `.env` or `data/`) |
| Browser (`npm run test:e2e`, Chrome, 1280×800) | **16 passed** quick tests; with `E2E_GENERATE=1` **18 passed** including a full DEMO render through the UI (4.0 min) and an uploaded-MP3 render (51 s). Each run starts its own server on port 3100 with a throwaway env file, data folder and `.next-e2e` build, so it never touches your running app or real `.env` keys. Tests delete the projects they create |
| `npm run typecheck` | clean |
| `npm run lint` | 0 errors, 27 warnings (see Known issues) |
| `npm run build` | production build succeeds, no warnings |
| Demo video, English | `samples/demo-en.mp4`: 27.5 MB, 44.01 s, 1080×1920, 30 fps, H.264 High + AAC 48 kHz, 1320/1320 frames, 11/11 validation checks |
| Demo video, Türkçe | `samples/demo-tr.mp4`: 35.9 MB, 40.92 s, 1227/1227 frames, 11/11 checks, İ ı ş ğ ç ü render correctly |
| Sample manifests and SRT | `samples/demo-*.manifest.json`, `samples/demo-*.srt` |
| Cancel and resume, live | Render cancelled at 21 %; 10/10 scene images and narration kept; resume re-ran only assemble/render/validate/export (`audio: skipped`, `visuals: skipped`); video validated (`scripts/cancel-resume-check.ts`) |

Demo render time: about 2 minutes on the development machine for 44 s of video (8 cores, ANGLE GPU).

## Acceptance tests A to I

| | Requirement | Evidence |
|---|---|---|
| **A** | No credentials: app launches, real video in DEMO, no paid calls | Playwright full DEMO generation through the UI (3.6 min); `samples/`; registry test proves DEMO projects only get demo providers even when keys exist |
| **B** | 45 s script, Keep Original ON: manifest spoken text identical to input minus identified tags; approval; MP4 | Verbatim proof tests on both samples; manifest test lists `[pause]` and `[whispers]` as identified non-spoken control and `scenesMatchNormalizedInput: true`; approval gate tested. **With live keys: not verified** |
| **C** | Upload a document; review/edit narration before voice or image generation | Importer tests for md/txt/docx/pdf (+ image-only PDF warning); browser test: upload → draft only on click → editable → bundle has no audio, no scenes, no job |
| **D** | Upload an MP3, finish without ElevenLabs TTS | Pipeline test with a fetch spy and a live-looking key set: zero provider calls, `provider: user-supplied`; browser test renders an MP3 made with `say` end to end |
| **E** | Regenerate scene 4; the others keep their assets | Test compares asset ids **and file SHA-256** of every other scene before/after; only scene 4 changes |
| **F** | Cancel and resume safely, no duplicate paid calls | Queue tests (atomic claim, re-queue, attempt count, cancel); provider-call cache test (resume makes no new calls); live mid-render cancel/resume above |
| **G** | H.264/AAC, 1080×1920, 30 fps, audio, right duration, SRT | `validateVideo` run on every render (11 checks) and on a synthetic file it correctly fails when wrong; SRT generated and round-tripped by tests |
| **H** | Usable at 1280 px, clear progress and errors | Browser tests at 1280×800: no horizontal scroll on any page, three panes, keyboard, progress banner, error notes |
| **I** | Max price before; actual vs estimated after | Generation dialog itemises the estimate and requires a maximum; Pipeline tab shows *Estimated* and *Actual usage* side by side with each line labelled `measured units` or `estimated` |

## Implemented

**Product**
- Five input modes plus CSV batch; wizard (Mode → Source → Settings → Illustrations → Script → Storyboard); Projects library with search and grid/list; Templates (six built-in plus your own: create from a form, duplicate, import one or many from JSON, edit, export, delete; `Use template` opens the wizard prefilled — custom templates are stored in SQLite and resolved by the wizard after `/api/templates` loads); Style Library; Settings.
- Editor: storyboard with drag reorder, split, merge, per-scene regenerate, style override, image upload; Remotion Player preview with safe-area guides, caption toggle and canvas ratio; waveform with scene boundaries and selectable, nudgeable caption words; pipeline, cost and validation views; keyboard shortcuts; collapsible panes; narrow-screen notice.
- Keep Original Script lock, Polish copy / Fit to duration / Preserve verbatim with diff and version history.
- Four built-in styles plus your own: add a style by describing it in words (free), letting the selected writing model expand your words (one small paid call, pennies, only on click), pasting or uploading JSON (one or many, all or nothing), copying an existing style, or picking the palette from an image (in the browser). Edit, duplicate, export, delete (refused while a project, a scene override or the Settings default uses it). Per-project style bible (notes, extra prompt, up to 6 reference images).
- Caption look per video: 7 fonts (Inter, Montserrat, Playfair Display, Lora, Bebas Neue, Courier Prime, Caveat), letter case (as written, ALL CAPS, all lower, Title Case; Turkish İ/ı handled), text and highlight colours, box or no box with opacity, shadow or outline, size S to XL, position. Chosen in the wizard (step 3) and the editor's Look tab, with a live preview that uses the renderer's CSS.
- Exports: MP4, SRT, narration MP3, manifest JSON, project ZIP; batch export folder with `summary.csv`.

**Engineering**
- Explicit state machine, derived step staleness, atomic job claim, resume on restart, cancellation with abort signals, bounded retries with backoff, spend ceiling checked before every provider call, provider-call cache.
- Adapters: Anthropic and OpenRouter (DeepSeek, MiniMax, custom models; schema-validated structured output, web-search plugin research only cites returned URL annotations), fal.ai, ElevenLabs (TTS, alignment, Scribe transcription). Configurable model IDs, prices, voice-model capabilities; the writing provider is chosen in Settings. OpenRouter responses that are cut off at the token limit are retried once with a doubled output budget; structurally broken JSON can be salvaged locally (complete, schema-valid trend ideas are kept instead of failing the whole report).
- Settings has a sticky save bar (status: saved / unsaved changes / invalid values, Discard, Save changes, ⌘S / Ctrl+S). Leaving the page with unsaved edits — by click, browser back or reload — asks whether to stay, discard or save and leave.
- Trend Radar (BYOK via treg.to): fetches TikTok trending searches, trending hashtags by market + industry, the viral sounds chart and an optional niche video search with the user's own `TREG_TOKEN`; every call is cost-capped, actual cost is read from `X-Treg-Cost-Micro`, failed sources become warnings, and the selected writing model turns the signals into grounded video ideas. Reports persist locally as a history (`data/cache/trends/<id>.json`, last 30; `trends-latest.json` keeps the newest). The Trend Radar page lists the saved reports (query, market, date, idea count, cost) and opens the selected report in a dialog on demand; a trash button deletes a report after confirmation (deleting the latest promotes the next newest report). Tested against mocked HTTP; a live run on 28 Dec 2026 (TR, "ottoman history and food", OpenRouter + DeepSeek V4.1 Flash) returned all four sources, the niche videos and 5 ideas with no warnings and $0.0043 total cost.
- ffprobe validation, two-pass loudness normalisation, music ducking, Desktop launcher.

## Real keys: what was checked without spending anything

Once real keys were present, only free read-only calls were made:

- Anthropic: key accepted, model `claude-sonnet-5-5` is available.
- ElevenLabs: key accepted, `eleven_v4` is available for text to speech on the account's plan; voice list loads (23 English, 2 tagged Turkish; all voices are offered because v4 is multilingual).
- fal.ai: cannot be checked for free; it is verified on the first illustration (the model comparison below used it live).

**No Claude or ElevenLabs generation call has been made with a real key.** A first paid run is the real test of those adapters.

## Not verified live (generation calls)

- Any call to Claude or ElevenLabs. Adapters are tested against mocked HTTP and the SDK's types; request shapes follow current documentation but a real run may need small adjustments. For fal.ai, only image generation was run live (model comparison); other models and parameter combinations remain untested. The OpenRouter adapter has been run live for Trend Radar idea generation (DeepSeek V4.1 Flash, 28 Dec 2026); its other calls (drafts, scene directions, styles, rewrites, research) have only been verified against mocked HTTP.
- `eleven_v4` on the Text-to-Speech endpoint: documentation lists it for content creation, but it was not exercised. Alignment is deliberately off for v3/v4 (see decisions).
- Claude web-search research and claim verification beyond the mocked flow.
- Reference-image conditioning on fal models (only attempted for Kontext/edit-style model IDs).

## Styles and captions
Verified with a real DEMO render: a user style (dark custom palette) and a Turkish caption look (Bebas Neue, ALL CAPS, outline) rendered as designed (“ışık” → “IŞIK”, “yeniden” → “YENİDEN”). Built-in styles keep their image and render hashes, so existing videos are not marked out of date; a caption look or a user style adds to the hash only when used.

## Image model per project
`options.imageModel` drives estimates, staleness and billing (`imageModelFor` / `imageCostPerImageUsd`). The wizard's Illustrations step forces the choice on live projects; the Look tab and the batch page set it too; Settings holds only the suggestion. Also fixed: a partial options PATCH no longer resets untouched options (Zod 4 default-filling), covered by a regression test.

## Image models

The default is Recraft V4.1 Flash ($0.007 per image), chosen from a seven-model comparison on real prompts (`docs/image-model-comparison.md`, `samples/model-comparison-*.jpg`). The adapter was verified live against it once (one image, 768×1344). Only the engraving style was compared; the other three styles are untested on the new default.

## Not implemented

- **Image-to-video clips.** Optional, opt-in and budgeted by design; not wired. The fal adapter has `animate()`; no UI or pipeline step uses it. Settings marks it reserved.
- **Parallax from depth maps.** Motion is 2.5D pan, zoom and drift on a single illustration; there are no separate depth layers.
- **OCR** for scanned PDFs (flagged, not extracted).
- **Document and audio rows in CSV batches** (they need file uploads; rejected with an explanation).
- **Light theme**, and a full mobile editor (narrow screens show a desktop-recommended notice).
- **Provider billing reconciliation.** Only ElevenLabs returns billed characters; other lines remain estimates.
- **Text-to-Dialogue / multi-speaker** generation.
- Music is user-supplied or a synthetic ambient bed in DEMO. No music is generated or fetched otherwise.

## Known issues and limits

- 27 lint warnings: mostly `react-hooks/set-state-in-effect` (input drafts mirror server data). Behaviour is correct; a keyed-component refactor would remove them. The rest are unused variables and two `exhaustive-deps` notices.
- A crash in the instant between a paid provider response and writing its file can lose that one response; the cache removes every other double-charge path.
- Per-scene narration (the v3/v4 default here) is measured at scene level; word positions inside a scene are estimated and labelled as such.
- Batch creation runs its rows inside one request, so a 100-row batch with URL/topic rows can take a while before the page redirects.
- Remotion downloads a headless Chrome on first render and needs a company licence for larger for-profit teams.
- The dev server is used by the Desktop launcher. `npm run build && npm start` is available and builds cleanly, but the launcher still starts dev mode.

## Next, in order of value

1. Run one real video with all three keys, with a low ceiling (about $1), and adjust adapters if a provider differs from the docs.
2. Confirm whether `eleven_v4` returns timestamps on your plan, then turn alignment on for exact caption timing.
3. Switch the launcher to the production build for faster starts.
