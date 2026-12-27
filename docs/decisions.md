# Decisions

Short records of choices that shaped the build, with the reason and what would change them.

A few notes refer to "the spec": the original build brief written before the code existed. It is not part of this repository; where it matters, the behaviour it asked for is described in the note itself.

### Local-first, two processes, SQLite
One local machine, one user. A web process plus a worker sharing SQLite (WAL) is the smallest thing that satisfies "never render in a request" and "resume after restart". No Redis or queue service. Revisit if it ever needs more than one machine.

### `node:sqlite` instead of `better-sqlite3`
Built into Node 22+, no native compile, no prebuild mismatch on a very new Node (25). It is loaded with `process.getBuiltinModule` so Next's bundler never has to resolve it. Trade-off: the module is still marked experimental upstream.

### Next.js without Cache Components
The scaffold enabled `cacheComponents`. This app is almost entirely request-time, DB-backed and interactive, so caching directives and Suspense-per-read would add friction and no benefit. Turned off; pages are thin shells over client views.

### Spoken text is sacred (the verbatim guarantee)
Scenes are exact slices of the normalised script, cut only at sentence, clause or word boundaries. `verifyVerbatim` compares word tokens of the input with the concatenated scenes and the storyboard builder refuses to save if they differ. Control tags (`[whispers]`) and speaker cues (`NARRATOR:`) are *identified* and excluded from the comparison; the manifest lists them. Splitting a scene inside a word or inside a tag is rejected. Reordering changes spoken order, so it requires an explicit unlock and is versioned.
*Found by tests:* ICU does not break a sentence before a lowercase `[tag]`, so tags are masked as capitals for segmentation only.

### User styles live in the database, resolved by id everywhere
A style id is now any slug, checked against the library (`unknown_style`) when a project, scene override, batch row or Settings default uses it. Built-in presets stay in code so they can never be broken by an edit; user styles are rows in `custom_styles`. Shared code calls `getPreset(id)`: the server resolves user styles through a database loader (the web process and the worker both register it), while the browser and the Remotion renderer, which have no database, resolve the styles that travel with the bundle (`bundle.styles`) and the render props (`props.styles`). The input format is deliberately forgiving: only `name` and `prompt` are required, everything else inherits from `basedOn` (which also picks the placeholder-art generator), long export names are accepted, unknown fields are warned about, and every validation problem is one readable line. Plain words are free (hex codes become the palette by role, keywords choose the base); Claude is optional and bounded (structured output, max 1200 tokens, about $0.014, shown on the button). Imports are all or nothing. A style cannot be deleted while anything uses it. Editing a user style changes only its own hashes: built-in styles contribute nothing new to hashes, so existing work is never invalidated.

### Captions are designed per video, on top of the style
`options.captionLook` holds only what the user changed (font, case, colours, box or effect, size, position); `{}` means "as the style designs it", and it is replaced whole on update. Fonts are bundled locally (SIL OFL, Latin + Latin Extended) so renders never need the network, and every one was checked for ı İ ğ ş ç ö ü. Casing is done in JavaScript with the project's locale instead of CSS `text-transform`, so Turkish gets İ/ı right. Without a box, captions get a soft shadow by default for legibility. The preview in the wizard and editor uses the same CSS function as the renderer.

### The illustration model is a per-project choice, asked for in the wizard
The image model stopped being a global Settings value. Every project stores `options.imageModel`; the estimate, the "is this illustration stale?" check, the budget guard and the actual-cost line all read the project's model (`imageModelFor`), so switching a model marks finished illustrations stale and prices a regenerate at that model's own rate. The wizard has a dedicated step (Mode → Source → Settings → **Illustrations** → Script → Storyboard) where cards show the real price per image and the cost for the expected scene count; nothing is preselected, the Settings default is only a labelled suggestion, and live projects cannot continue without a click (DEMO art is a free, locked card). Batches pick one model for the whole batch (`image_model_required` otherwise). The editor's Look tab can switch it, and Settings now only says "Default image model", since each new video is asked anyway.

### A partial options update never resets the fields it does not mention
Zod 4 applies defaults inside optional fields, so `ProjectOptionsSchema.partial()` parsed `{ captionStyle: "word" }` into a full options object with `voiceId: ""`, `voiceConfirmed: false`, `music.enabled: false`, `imageModel: ""` and so on — every PATCH from the editor silently cleared the voice, the confirmations, the music track and the title card. `ProjectOptionsPatchSchema` (all fields `.optional()`, no defaults) is used by both project routes now, and `createDraft`/`updateProject` take `ProjectOptionsPatch`. A regression test patches four single fields and asserts nothing else moved.

### Language and voice are never assumed
Both are explicit, confirmed choices, on every path. In the wizard the language shows a *suggestion* (from a template or sample) that only a click turns into a choice, and the voice must be picked, listened to and confirmed ("Use this voice"); Continue is locked until both are done, and changing the language or switching DEMO withdraws the voice confirmation. A looks-like-the-other-language check (Turkish vs English, local and heuristic) warns but never blocks. The same rule is enforced at the last gate on the server: `planGeneration` returns blockers and `startGeneration` refuses until `languageConfirmed` and `voiceConfirmed` are set, so the Projects-page demo shortcut, resumed drafts and API callers cannot skip it (the editor's Generate dialog asks for it inline). Batch: an empty `language` cell is an error, and each language group needs its language confirmed and a voice chosen and confirmed before Start. Projects that already have narration are grandfathered, because their voice has been used. Audio mode needs only the language. DEMO voices have a free local sample (`/api/voices/preview`) and ElevenLabs voices use the provider's sample.

### One storyboard build per project at a time
Building a storyboard asks Claude for scene directions, which takes 15 to 25 seconds. Clicking Approve again during that time started overlapping builds that each inserted a full set of scenes (four clicks left 60 scenes), and the verbatim check then correctly refused the result. Fixes: a per-project async lock around `buildStoryboard` and `draftScript` (a second click waits, then finds every scene in place and reuses it), the lossless-split proof now runs on the planned scenes before anything is written, and the buttons show "Building storyboard…" with a note and stay disabled. Regression test: four simultaneous approvals produce one set of scenes.

### Keep Original Script is a lock, not a mode
While on, the script text is read-only everywhere (wizard, editor, API returns 409 `script_locked`). Polish copy and Fit to duration are separate, explicit actions that show a word diff, save the previous text as a version, and need acceptance. Preserve verbatim restores the original and re-locks.

### Staleness is derived, not stored
See architecture. It removes a whole class of "forgot to mark X stale" bugs and makes "regenerate only what changed" a simple hash comparison. Scene image seeds depend on the scene id (not its text), so splitting or editing words does not throw away art.

### DEMO mode is real, explicit and isolated
Placeholder media is allowed only in explicit DEMO mode. DEMO uses the macOS `say` voice where available (real speech, per-scene so timing is measured; a synthetic tone elsewhere) and procedural SVG art rasterised with sharp, burned with a small "DEMO ART" label. The registry gives DEMO projects only demo providers and refuses to give live projects demo fallbacks. Default is DEMO when any key is missing, shown as a switch with a plain-language explanation.

### Voice models: configurable capabilities, safe defaults
ElevenLabs keeps adding models. Tag support, alignment support and character limits live in Settings per model ID, not in code. `eleven_v4` is the default (documented to interpret audio tags, 10,000-character limit); `eleven_v3`, `eleven_v4_turbo`, `eleven_multilingual_v2` and `eleven_flash_v2_5` are pre-listed. **Alignment is off for v3/v4** because the documentation does not state that the timestamps endpoint accepts them; with it off Kumquat synthesises scene by scene, which gives measured scene boundaries and approximate word timing (flagged in the UI). Turn it on in Settings once verified on your plan. Models that do not interpret tags get them stripped before synthesis, never spoken. Transcription defaults to `scribe_v2` (`scribe_v1` is deprecated).

### Captions come from timing, and say when they are approximate
Captions, waveform markers and SRT all read one `words[]` array. When timing is only approximate (per-scene measurement, or a supplied recording without word timestamps) the UI says so and lets you nudge words by 50 ms steps; edits are recorded as `manual`.

### One Remotion composition, never per-job code
`Kumquat` is driven by `RenderProps`. The same component powers the in-browser Player and the headless render, so preview and output cannot drift. Fonts and grain texture are bundled and loaded from a base URL so rendering works offline. The bundle is cached by a hash of `src/remotion` and `src/shared`.

### Render assets over a loopback server
Headless Chrome cannot read `file://` from an `http://` page. The worker serves project media on `127.0.0.1:<random>/<token>/…` for the duration of one render.

### File size: grain is the cost
The first demo came out at 591 MB. Measured causes: high-frequency grain baked into every image (4 MB PNGs) and a full-strength per-frame grain overlay. Removing the baked grain (images 0.75 MB) and making overlay grain a setting (default 0.2, CRF 23) gives ~26–36 MB for 40–45 s. Measured: no grain ≈ 10 MB, 40% ≈ 38 MB, 100% ≈ 83 MB.

### Default image model: Recraft V4.1 Flash
After the first real run, FLUX.1 dev was about 80% of a video's cost ($0.059 per image at our size, confirmed from fal's pricing API) and the output was unsatisfying. A bake-off of seven models on real scene prompts (see `docs/image-model-comparison.md`, images in `samples/`) found Recraft V4.1 Flash at $0.007 per image at least as good for engraving, with Recraft V4.1 and Seedream V5 Flash as the quality options. The adapter now reads each model's public OpenAPI input schema and sends only the fields it declares (Recraft has no seed or negative prompt; Nano Banana takes an aspect ratio instead of a pixel size; GPT Image would default to its costliest quality tier, so `quality` is pinned to medium). Settings offers a priced dropdown. Trade-off: Recraft outputs 768×1344, upscaled in the video.

### Image-to-video is not in this version
Image-to-video is optional, opt-in and budgeted by design. Every scene already gets 2.5D pan, zoom and drift for free. The fal adapter has an `animate()` method, but nothing in the pipeline or UI calls it, and Settings marks it reserved rather than pretending it works.

### Provider adapters are small and injectable
Every adapter takes `fetchImpl`/`subscribe`/`client` so tests run against mocked HTTP: no key, no spend. Errors are mapped to `auth | quota | rate_limit | timeout | content_policy | bad_request | server | network` with a retryable flag; only retryable errors are retried (bounded, exponential backoff with jitter). Anthropic output is schema-validated (`zodOutputFormat`), and a source URL is accepted only if it was actually returned by the search tool.

### The writing provider is a choice, not a dependency
Everything that writes (narration drafts, storyboard directions, rewrites, style drafts, translation, web research) goes through `ScriptProvider` resolved by `getScriptProvider` from Settings. Anthropic stays available directly; OpenRouter offers DeepSeek and MiniMax presets plus any custom OpenRouter model ID through one OpenAI-compatible `/chat/completions` adapter. Structured calls ask for `response_format: json_schema`, validate the result with Zod, and fall back to schema-in-prompt when an endpoint rejects structured outputs. Research on OpenRouter uses the `web` plugin (with a small per-search fee) and accepts a cited URL only when it appears in the returned `url_citation` annotations. Prices are per-provider in Settings (`claude*` and `openRouter*` per 1M tokens) so estimates and actual-cost reports follow the selected model.


### URL import is deliberately conservative
Public pages only; DNS-resolved private addresses refused on every redirect; robots.txt honoured; 401/402/403 produce "paste the text instead" rather than any workaround.

### Batch: script rows run, other rows wait for approval
Editorial approval comes before narration is generated, so script rows start immediately; topic and URL rows draft narration and stop at `awaiting_script_approval`. Document and audio rows need uploads and are rejected from CSV with an explanation. Per-batch parallelism is enforced in the SQL claim; the batch ceiling is checked before each video starts.

### Replaced an unknown dependency
The shadcn generator for this Next version added an npm package named `cn` for the class-merging helper. A two-line local `cn` (clsx + tailwind-merge) replaces it; one fewer unaudited dependency.

### Trend Radar is BYOK through treg.to, not a bundled data subscription
Trend Radar needs live TikTok signals, but shipping a shared data-provider key in an open-source app would be leaked on day one and would make the maintainer pay for every user. Instead the user brings their own treg.to token (`TREG_TOKEN`): treg keeps upstream credentials server-side, routes to a working provider, and returns actual cost in `X-Treg-Cost-Micro`. Every call is sent with `X-Treg-Route-Max-Cost` so a bad route or a per-hit tool cannot overspend silently. The model is not asked to invent trends: it receives a compact summary of observed searches, hashtags, sounds and example videos, and every idea has to cite those signals. If the user has no treg account, the UI and docs point to the maintainer's affiliate signup link and label it as an affiliate link.

### Inter everywhere
Per request, one typeface family: Inter for the interface, captions and title cards, bundled as local variable fonts (Latin and Latin-Extended, so Turkish İ ı ş ğ render correctly). JetBrains Mono for small metadata.

### Desktop launcher
`Kumquat.app` is a tiny bundle that runs a shell script: reuse a running server, else start web + worker, wait for `/api/health`, open the browser. It does not copy the project; it points at this folder.

### Lint
`react-hooks/set-state-in-effect` is a warning, not an error: inputs mirror server data until edited, which the new React lint dislikes. A keyed-component refactor is listed in status.md.
