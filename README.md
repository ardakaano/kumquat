# Frameflow

**From words to editorial films.** A local-first video studio that turns a script, topic, document, article or your own recording into a finished short-form video, with you in control of every step.

Import → Prepare → Storyboard → Produce → Review → Export.

Everything runs on your Mac. Your material stays on disk. Nothing is sent to a paid provider until you have seen an estimate and set a maximum spend.

## Start it

**Easiest:** double-click **Frameflow.app** on the Desktop. It starts the web UI and the background worker if needed and opens <http://127.0.0.1:3000>. (Create it with `npm run install:launcher`.) Stop everything with `npm run stop`.

**From a terminal:**

```bash
cd ~/Desktop/frameflow
npm install                 # first time only
cp .env.example .env        # optional: add your API keys
npm run dev                 # web UI + worker, bound to 127.0.0.1 only
```

Requirements: macOS, Node.js 22+ (developed on 25), FFmpeg (`brew install ffmpeg`). The first render downloads a headless Chrome for Remotion (about 100 MB, once).

### No API keys? Use DEMO mode

DEMO mode needs no credentials and makes **no paid calls**. Narration is the macOS system voice (Samantha, Daniel, Yelda for Turkish), illustrations are generated locally and labelled "DEMO ART", and the result is a real 1080×1920 H.264/AAC MP4. On the Projects page, **Try the English demo** or **Türkçe demo** builds a sample project in one click.

### Adding keys (once)

**Easiest:** open **Settings → API keys**, paste each key into its box and press **Save**. Then press **Test (free)** to check it. It takes effect immediately, no restart.

Or edit the `.env` file in the project folder by hand (`cp .env.example .env`); restart Frameflow afterwards. Either way the keys are saved to `.env` (readable only by you), read on the server only, never stored in the database, never logged, never sent back to the browser.

```
ANTHROPIC_API_KEY=   # scripts, storyboards, research, Polish copy
FAL_KEY=             # illustrations
ELEVENLABS_API_KEY=  # narration, transcription
```

Settings shows each key as Set / Not set. Model IDs, unit prices, spending ceilings and voice-model capabilities are all editable there, because providers rename models and change prices.

## What you can do

| Input | What happens |
|---|---|
| **Script to Video** | Paste a finished script. *Keep Original Script* is on by default: the spoken text is never rewritten. Frameflow only splits it into scenes and writes visual directions. Polish copy, Fit to duration and Preserve verbatim are separate actions that show a diff and are reversible. |
| **Topic to Video** | Claude drafts narration, optionally researching the web. Only sources actually found can be cited; unverifiable claims are flagged for you to approve or edit. |
| **Document to Video** | `.md`, `.txt`, `.pdf`, `.docx` are parsed locally into an editable narration draft. Scanned PDFs are flagged (no OCR yet). |
| **URL to Video** | Public articles only. Respects robots.txt, never bypasses paywalls, refuses private addresses. If fetching fails, paste the text. |
| **Audio to Video** | Your `.mp3`/`.wav` is authoritative: ElevenLabs narration is never called, and the video is exactly as long as the audio. Paste or transcribe a transcript and correct it. |
| **Batch from CSV** | Many videos at once with a whole-batch cost preview, a maximum spend, parallelism limit, per-video progress, retry of failures and an export folder. |

Language, voice and the illustration model are always chosen by you: the wizard asks for the language, for a voice you can listen to and confirm, and for the image model with its price per image; generation will not start without them (also for demos and batches).

Styles: four built in, and you can add your own in the Style Library by describing it in words, pasting JSON, copying a style or picking colours from an image. Captions: pick the font, letter case (ALL CAPS, all lower, Title Case), colours, background box or outline, size and position for each video.

The editor has three panes: storyboard (drag to reorder, split, merge, regenerate one scene), a live Remotion preview with waveform timeline, safe-area guides and caption controls, and scene details (visual prompt, transition, motion, style override, image upload, duration).

Exports: MP4 (H.264 + AAC, 1080×1920, 30 fps), SRT, narration audio, a JSON manifest, and a zipped project package.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Web UI + worker together |
| `npm run dev:web` / `npm run worker` | Run them separately |
| `npm run stop` | Stop web UI and worker |
| `npm run build && npm start` | Production build and run |
| `npm test` | 155 unit and integration tests (Vitest, isolated temp data) |
| `npm run test:e2e` | Browser tests at 1280 px (Playwright + Chrome). `E2E_GENERATE=1` adds the full ~3 minute DEMO render |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm run demo` | Render a DEMO video from the command line (`npm run demo -- tr samples`) |
| `npm run install:launcher` | (Re)create the Desktop app icon |

## Where things live

```
data/                      git-ignored: database, projects, caches
  frameflow.db             SQLite (projects, scenes, jobs, assets, provider-call cache, settings)
  projects/<id>/           audio/ images/ render/ exports/ uploads/ references/ logs/
  batches/<id>/            exported batch folders
  logs/                    launcher and app logs
src/shared/                pure logic used by UI, worker and Remotion (script, captions, timing, costs, state)
src/lib/                   server: db, providers, pipeline steps, importers, batch
src/remotion/              the one Remotion composition used for preview and final render
src/worker/                the separate Node process that runs long jobs
src/app, src/components/   Next.js UI
docs/                      architecture, decisions, status and test results
samples/                   demo videos, SRT and manifests produced by this build
```

## Notes

- **Remotion licence.** Remotion is free for individuals and small teams but needs a paid company licence for larger for-profit companies. See remotion.dev/license.
- **Fonts.** Inter (SIL Open Font License), bundled locally so renders work offline.
- **Privacy.** Uploaded documents are stored privately and are never served by the media route. The server only answers requests addressed to localhost.

See [docs/status.md](docs/status.md) for exactly what is implemented, what is not, and the verified test results.
