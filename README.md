<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/kumquat-logo-on-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="public/brand/kumquat-logo.png">
    <img src="public/brand/kumquat-logo.png" alt="Kumquat" width="420">
  </picture>
</p>

# Kumquat

[![CI](https://github.com/ardakaano/kumquat/actions/workflows/ci.yml/badge.svg)](https://github.com/ardakaano/kumquat/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**From words to editorial films.** Kumquat is a local-first video studio that turns a script, a topic, a document, an article or your own recording into a finished short-form video, with you in control of every step.

Import → Prepare → Storyboard → Produce → Review → Export.

Everything runs on your own machine. Your material stays on disk. Nothing is sent to a paid provider until you have seen an estimate and set a maximum spend.

> **Project status: early alpha (v0.1).** DEMO mode, rendering, validation, queueing, cancel/resume, import and the UI are verified end to end. The live provider adapters (Claude, fal.ai, ElevenLabs) are covered by mocked-HTTP tests and free key checks; only image generation has been exercised live so far. Expect rough edges and breaking changes. See [docs/status.md](docs/status.md) for exactly what is built, what is not, and what was verified.

## Requirements

- **macOS** is the primary platform (developed on macOS on Apple silicon). The engine is plain Node.js and FFmpeg and runs on Linux and Windows too, though the maintainer has only tested macOS; a community Windows install test succeeded. The desktop launcher and the system-voice DEMO narration are macOS-only. Platform notes and workarounds are in the [user guide](docs/USAGE.md) ([Türkçe kullanım kılavuzu](docs/USAGE.tr.md)).
- **Node.js 22.5 or newer** (developed on Node 25).
- **FFmpeg and ffprobe** on your `PATH` (`brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Debian/Ubuntu), or point `FFMPEG_PATH` / `FFPROBE_PATH` at them.
- Optional: **yt-dlp** for YouTube, Instagram Reels and TikTok URL import (`brew install yt-dlp` or `pipx install yt-dlp`), or set `YTDLP_PATH`.
- The first render downloads a headless Chrome for Remotion (about 100 MB, once).

## Quick start

```bash
git clone https://github.com/ardakaano/kumquat.git
cd kumquat
npm install                 # first time only
cp .env.example .env        # optional: add your API keys
npm run dev                 # web UI + worker on http://127.0.0.1:3000
```

Open <http://127.0.0.1:3000>. The first launch opens the **setup wizard**: it checks FFmpeg and the worker, lets you choose free DEMO mode or connect provider keys, and sets your defaults. It can be reopened later from Settings.

New here? Read the **user guide**: [English](docs/USAGE.md) · [Türkçe](docs/USAGE.tr.md).

By default both processes bind to `127.0.0.1` only and the API rejects non-localhost hosts and cross-site requests. Kumquat has no login and is meant for one person on one machine: **do not expose it to a network or the internet** (see [SECURITY.md](SECURITY.md)).

**Optional macOS app icon:** `npm run install:launcher` creates `Kumquat.app` on your Desktop (or pass another folder) that starts the web UI and worker if needed and opens the browser. Stop everything with `npm run stop`.

### No API keys? Use DEMO mode

DEMO mode needs no credentials and makes **no paid calls**. Narration uses the macOS system voice (`say`: Samantha or Daniel for English, Yelda for Turkish; on other systems it falls back to a synthetic tone), illustrations are generated locally and labelled "DEMO ART", and the result is a real 1080×1920 H.264/AAC MP4. On the Projects page, **Try the English demo** or **Türkçe demo** builds a sample project in one click.

### Adding API keys

Either open **Settings → API keys**, paste each key into its box, press **Save** and use **Test (free)** to check it (no restart needed), or edit `.env` by hand and restart Kumquat.

| Variable | Used for |
|---|---|
| `ANTHROPIC_API_KEY` | writing models on Anthropic: Claude models for scripts, storyboards, research, Polish copy |
| `OPENROUTER_API_KEY` | writing models on OpenRouter: DeepSeek, MiniMax and any other OpenRouter model |
| `FAL_KEY` | illustrations (fal.ai) |
| `ELEVENLABS_API_KEY` | narration and transcription |
| `TREG_TOKEN` | TikTok trend research in **Trend Radar** — **your own** treg.to token, not a provider key (treg injects provider credentials server-side) |

Set the **writing provider** in **Settings → Models**: Anthropic (Claude) directly, or OpenRouter with a DeepSeek, MiniMax or custom model. Everything that writes — topic and document drafts, storyboard directions, web research, Polish copy / Fit to duration, translation, AI style drafts and Trend Radar ideas — uses the selected provider and model. DeepSeek and MiniMax presets ship with current OpenRouter prices; custom OpenRouter model IDs and prices can be edited in Settings.

**Local models and other providers.** Settings → Models also connects a **local model** (Ollama, LM Studio, llama.cpp or vLLM through its OpenAI-compatible endpoint, no API key, $0 per token) and **Other providers**: any other OpenAI-compatible API you add yourself (Groq, Together, Mistral, xAI, OpenAI, a self-hosted server…) with its name, base URL, model ID and prices. `Discover models` lists what a local or custom server offers. Web research needs Anthropic or OpenRouter; local and other providers write from the model's own knowledge and flag factual claims for your approval. See the [user guide](docs/USAGE.md) for steps.

**Trend Radar (BYOK).** New to treg? Create a token at [go.treg.to/arda](https://go.treg.to/arda) *(affiliate link)*, run `treg org agent-new kumquat`, and paste it as `TREG_TOKEN`. Calls are billed to your own treg balance (fractions of a cent per lookup, each capped), or to provider keys you connect in treg (TikHub, AnyAPI, ScrapeCreators) so they never touch the treg balance.

Keys are read on the server only. They are written to `.env` (git-ignored, permissions `600`), never stored in the database, never logged, and never sent back to the browser. Model IDs, unit prices, spending ceilings and voice-model capabilities are editable in Settings, because providers rename models and change prices. `.env.example` lists the optional settings too.

## What you can do

| Input | What happens |
|---|---|
| **Script to Video** | Paste a finished script. *Keep Original Script* is on by default: the spoken text is never rewritten. Kumquat only splits it into scenes and writes visual directions. Polish copy, Fit to duration and Preserve verbatim are separate actions that show a diff and are reversible. |
| **Topic to Video** | The selected writing model (Claude, or DeepSeek / MiniMax / another OpenRouter model) drafts narration, optionally researching the web. Only sources actually found can be cited — Anthropic returns web-search citations, OpenRouter returns the web plugin's URL annotations; unverifiable claims are flagged for you to approve or edit. |
| **Trend Radar** (BYOK) | Enter a niche and market. Kumquat fetches TikTok trending searches, trending hashtags for that country + industry, the viral sounds chart and (optionally) niche videos through **your own treg.to token**, then the selected writing model turns those signals into grounded video ideas with hooks, outlines, styles and evidence. One click creates a Topic-to-Video draft from an idea. Each treg call is cost-capped and the actual spend is shown. Reports are kept in a local history (last 30): the page lists them and opens the one you pick in a dialog instead of pinning the latest report to the page. Reports can be deleted from the list after a confirmation. |
| **Document to Video** | `.md`, `.txt`, `.pdf`, `.docx` are parsed locally into an editable narration draft. Scanned PDFs are flagged (no OCR yet). |
| **URL to Video** | Public articles, plus YouTube, Instagram Reels and TikTok links (via optional `yt-dlp`). Articles respect robots.txt; Kumquat never bypasses paywalls or logins and refuses private addresses. If fetching fails, paste the text. |
| **Audio to Video** | Your `.mp3`/`.wav` is authoritative: ElevenLabs narration is never called, and the video is exactly as long as the audio. Paste or transcribe a transcript and correct it. |
| **Templates** | A template pre-fills the wizard (mode, style, language, length, format, captions, hook title). Six built-ins ship with Kumquat; on **Templates**, *New template* saves your own from a short form, *Duplicate* copies a built-in, and *Import JSON* accepts a pasted or uploaded `.json` file (one template, a list or `{ "templates": [...] }`). Custom templates can be edited, exported as JSON and deleted, and *Use template* opens the wizard already filled in. |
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
| `npm run stop` | Stop web UI and worker (uses `lsof`) |
| `npm run build && npm start` | Production build and run |
| `npm test` | Unit and integration tests (Vitest, isolated temp data) |
| `npm run test:e2e` | Browser tests at 1280 px (Playwright + Chrome); `E2E_GENERATE=1` adds the full DEMO render |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm run demo` | Render a DEMO video from the command line (`npm run demo -- tr samples`) |
| `npm run install:launcher` | (Re)create the macOS Desktop app icon |

## Project layout

```
src/shared/                pure logic used by UI, worker and Remotion (script, captions, timing, costs, state)
src/lib/                   server: db, providers, pipeline steps, importers, batch
src/remotion/              the one Remotion composition used for preview and final render
src/worker/                the separate Node process that runs long jobs
src/app, src/components/   Next.js UI
docs/                      architecture, decisions, status, user guides and model comparison
public/                    bundled fonts (with their licences), textures, icon
samples/                   tracked demo manifests/SRTs and model-comparison images
scripts/                   dev/stop helpers, launcher, demo render, maintenance scripts
data/                      git-ignored runtime folder, created on first run:
  kumquat.db               SQLite (projects, scenes, jobs, assets, provider-call cache, settings)
  projects/<id>/           audio/ images/ render/ exports/ uploads/ references/ logs/
  batches/<id>/            exported batch folders
  logs/                    launcher and app logs
```

Demo MP4s are rendered locally and git-ignored because of their size; generate them with `npm run demo`. The macOS launcher writes its logs to `~/Library/Logs/Kumquat/`. Keep the project folder outside Desktop/Documents/Downloads if you use the launcher: macOS privacy protection can block a Finder-launched app from starting the server there. See [docs/architecture.md](docs/architecture.md) for how the pieces fit and [docs/decisions.md](docs/decisions.md) for why they are built this way.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the development setup, checks to run before opening a PR, and pointers into the architecture. By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## License

Kumquat is [MIT](LICENSE) © 2026 Arda Kaan Özcan.

Third-party notes:

- **Remotion licence.** Kumquat renders with [Remotion](https://www.remotion.dev). Remotion is free for individuals and small teams but needs a paid company licence for larger for-profit companies; see [remotion.dev/license](https://www.remotion.dev/license). Kumquat's MIT licence does not replace that licence.
- **Fonts.** Inter, JetBrains Mono and the seven caption fonts are bundled locally under the SIL Open Font License 1.1 so renders work offline. Copyright notices and full licence texts are in [public/fonts/LICENSES.md](public/fonts/LICENSES.md) and `public/fonts/licenses/`.
- **Providers.** Claude (Anthropic), OpenRouter (including DeepSeek and MiniMax models), fal.ai and ElevenLabs are optional third-party services governed by their own terms and pricing. Kumquat is not affiliated with them. Provider logos in `public/logos/` are used only to identify the service a key belongs to.
- **treg.to.** Trend Radar is optional and uses the user's own treg.to token; Kumquat holds no treg team token or provider key. The treg.to signup links in the app, README and docs are the maintainer's affiliate link (`https://go.treg.to/arda`).
- **Brand assets.** Kumquat's logo, icon and favicon files live in `public/brand/` and `public/favicon*`.
- **Privacy.** Uploaded documents are stored locally and are never served by the media route. Imported pages and provider responses are treated as untrusted input; secrets are redacted from errors.
