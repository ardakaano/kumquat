# Architecture

## Shape of the system

Two local processes share one SQLite database and one data folder. Nothing else is required: no Redis, no queue service, no cloud.

```
 Browser ──HTTP──▶ Next.js (web, 127.0.0.1)  ──┐
   ▲  Remotion Player (preview)                │  SQLite (WAL)  +  data/projects/<id>/…
   │                                           │
   └── polls /api/projects/:id every 1–5 s     ├──────────────▶ Worker (Node, tsx)
                                                │                 • claims jobs atomically
                  desktop icon / npm run dev ──┘                 • runs pipeline steps
                                                                  • Remotion render + FFmpeg
                                                                  • provider adapters (HTTP)
```

- **Web** (`src/app`, `src/components`) never renders video and never calls a paid provider for production work. It validates input (Zod), edits rows, and enqueues jobs.
- **Worker** (`src/worker/index.ts`) polls the `jobs` table, claims the oldest eligible job with one atomic `UPDATE … RETURNING`, and executes it. It writes a heartbeat so the UI can say "Worker offline". A pid file prevents two workers.
- **Resume.** On start the worker re-queues every `running` job. Steps are idempotent: they look at persisted state and files and skip what exists.

## Module map

| Area | Path | Responsibility |
|---|---|---|
| Pure logic | `src/shared/` | `script` (normalise, tags, segmentation, verbatim proof), `captions` (phrases, SRT), `timing` (scene/narration reconciliation), `costs`, `state` (state machine + derived step status), `render` (props, hashes), `styles`, `demo-art`, `batch`, `csv`. No I/O, so UI, worker and Remotion share it. |
| Persistence | `src/lib/db/` | `index.ts` (schema, migrations, `node:sqlite`), `repo.ts` (all queries). Migration 2 adds `custom_styles`; migration 3 adds `custom_templates`. |
| Templates | `src/shared/templates.ts`, `src/shared/template-input.ts`, `src/lib/templates.ts` | Six built-ins live in code; user templates live in SQLite (`custom_templates`) and are registered client-side by `useTemplates()` so `templateById` resolves them in the wizard. `template-input` validates form/JSON input with readable errors; `/api/templates/import` imports one or many atomically. |
| Styles | `src/shared/styles.ts`, `src/shared/style-input.ts`, `src/lib/styles.ts` | Built-in presets live in code; user styles live in SQLite. `getPreset(id)` resolves both: on the server through a database loader (web and worker), in the browser and the Remotion renderer through styles registered from the bundle / render props. `style-input` turns JSON, plain words or a copied style into a full preset with readable errors. |
| Captions | `src/shared/fonts.ts`, `src/shared/caption-css.ts` | Seven bundled OFL fonts (Turkish-complete), the project's caption look resolved over the style (`resolveCaptionStyle`), locale-aware casing, and the CSS shared by the renderer and the in-app previews. |
| Providers | `src/lib/providers/` | Interfaces in `types.ts`; adapters `anthropic`, `openrouter` (DeepSeek, MiniMax and any OpenRouter model, with JSON-schema structured outputs and the web-search plugin), `falai`, `elevenlabs`; DEMO providers in `demo/`; `registry.ts` is the only place a provider is chosen. Writing-model presets and pricing helpers live in `src/shared/llm-models.ts`. |
| Pipeline | `src/lib/pipeline/` | `storyboard`, `audio`, `visuals`, `render` (Remotion), `validate` (ffprobe), `export` (SRT, manifest, zip), `produce` (step orchestration), `context` (cancel + budget). |
| Imports | `src/lib/importers/` | `document` (md/txt/pdf/docx), `url` (SSRF-guarded, robots-aware). |
| Service layer | `src/lib/projects.ts`, `src/lib/batch.ts` | Rules the UI relies on: locks, staleness, planning, generation start, scene operations. |
| API | `src/app/api/**` | Thin route handlers over the service layer. Every handler goes through `handle()` which rejects non-localhost Host headers and maps errors to readable JSON. |
| Trends | `src/lib/treg.ts`, `src/lib/trends.ts`, `src/shared/trends.ts` | BYOK Trend Radar: calls treg.to catalog tools with the user's `TREG_TOKEN` and per-call cost caps (`X-Treg-Route-Max-Cost`), parses TikTok search/hashtag/sound/video signals, asks the selected writing model for grounded ideas and saves each report to a local history (`data/cache/trends/<id>.json`, last 30; `trends-latest.json` keeps the newest). |
| Video | `src/remotion/` | One composition, `Kumquat`, driven entirely by `RenderProps`. Used by the in-browser Player and by the headless render. |

## Data flow for one video

1. **Import.** Wizard creates a draft project (`script_ready`). Documents/URLs are extracted and kept apart from narration; audio files are probed.
2. **Prepare.** For Topic/Document/URL a narration draft is produced on request (Claude, or an AI-free extractive draft). The script awaits approval (`awaiting_script_approval`).
3. **Storyboard.** `buildStoryboard` splits the approved script into scenes that are exact slices of it, then asks the director (Claude, or local heuristics) for visual prompts, motion and transitions for *new* scenes only. It then proves `verifyVerbatim(script, scenes)` or refuses to save. Scenes with unchanged text keep their id and art.
4. **Approval.** The editor shows `planGeneration`: itemised estimate, missing keys, blockers. `startGeneration` requires a maximum spend ≥ estimate and ≤ the per-video ceiling (DEMO: none needed).
5. **Produce** (one job, six steps, each recorded in `job_steps`):
   `audio` → `visuals` → `assemble` → `render` → `validate` → `export`.
   - *audio*: ElevenLabs (or DEMO voice, or the user's recording). Either one call with alignment, or scene by scene with measured durations. Loudness-normalised (two-pass EBU R128, −16 LUFS); waveform peaks stored.
   - *visuals*: only scenes whose desired image hash differs from the stored one; bounded concurrency; bounded retries with exponential backoff; a provider-call cache keyed by request hash prevents double charges on resume.
   - *render*: Remotion bundle (cached by source hash) + loopback asset server; H.264/AAC.
   - *validate*: ffprobe checks (codec, pixel format, resolution, fps, audio stream, duration tolerance, frame count, levels, every image decodes). On failure only the render stage is retried once.
   - *export*: SRT from the same word timings the captions use, manifest, narration MP3, thumbnail.
6. **Review/Export** in the editor; edits mark only the affected stages stale.

## State machine

Project status (stored): `draft → script_ready → awaiting_script_approval → storyboard_ready → awaiting_generation_approval → generating_audio → generating_visuals → assembling → rendering → validating → complete`, plus `failed`, `cancelled`, `paused`. Allowed transitions live in `shared/state.ts` and are unit-tested.

Step status (**derived, never stored**): `pending | ready | running | stale | failed` for `script, storyboard, audio, visuals, render`. Staleness is computed by comparing hashes: the script against the scenes, the desired image hash (prompt, style, seed, model, references, format) against the one used, the audio hash (script, voice, model, provider) against the one used, and the render hash (everything the video depends on, plus `RENDER_VERSION`) against the last render. Because nothing is propagated by hand, nothing can be forgotten.

## Cost-control policy

1. Prices are settings, not code. Everything shown before generation is labelled *estimated*.
2. Nothing paid starts without an approved maximum spend, enforced twice: at start (`≥ estimate`, `≤ ceiling`) and before **every** provider call (`ctx.assertBudget`). Hitting the ceiling pauses the project with the reason; finished work is kept.
3. Idempotency: image and narration requests are cached by a hash of their inputs inside the project. A resumed or retried job re-reads files instead of paying again. (A crash in the instant between a provider response and the file write can still lose one paid response; that window is tiny and is not hidden.)
4. After the fact, **actual** usage is shown separately from the estimate, with each line marked `measured units` (ElevenLabs reports billed characters) or `estimated` (fal.ai and Claude do not return a billed price).
5. Batches add a whole-batch ceiling checked before each video starts, and a per-batch parallelism limit enforced in the claim query.
6. DEMO projects can never receive a paid provider; live projects never silently fall back to DEMO.

## Security and privacy

- Server bound to `127.0.0.1`; handlers reject any other `Host` (DNS-rebinding guard).
- Keys only in `.env`; redacted from logs and error text.
- Media route serves only assets of that project, only whitelisted kinds (never documents or transcripts), with Range support and a path-traversal guard.
- URL import resolves DNS and refuses loopback/private/link-local addresses on every redirect, respects robots.txt, never retries around paywalls.
- Remotion render reads assets through a loopback server guarded by a random per-render token.

## Implementation sequence (as built)

1. Scaffold, design tokens, shared pure logic with tests (verbatim segmentation first).
2. SQLite schema, repository, job queue with atomic claim and resume.
3. DEMO providers, then the Remotion composition; first real MP4 validated offline.
4. UI shell, projects, wizard, editor.
5. Real provider adapters with mocked-HTTP tests; importers; scene-level editing; SRT, manifest, zip.
6. Batch; desktop launcher; bitrate work; browser tests; docs.
