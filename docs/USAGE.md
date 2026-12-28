# Kumquat user guide

Kumquat turns a script, a topic, a document, an article or your own recording into a finished short-form video. It runs entirely on your computer: your files stay on disk, and nothing is sent to a paid provider until you have seen an estimate and set a maximum spend.

Türkçe: [Kullanım kılavuzu (Türkçe)](USAGE.tr.md)

> Project status: early alpha (v0.1). Expect rough edges and breaking changes. See [status.md](status.md) for what is verified.

## Contents

1. [What you need](#1-what-you-need)
2. [Install and start](#2-install-and-start)
3. [First launch: the setup wizard](#3-first-launch-the-setup-wizard)
4. [API keys and DEMO mode](#4-api-keys-and-demo-mode)
5. [Make your first video](#5-make-your-first-video)
6. [The editor, generation and export](#6-the-editor-generation-and-export)
7. [Settings](#7-settings)
8. [Templates, styles, Trend Radar and batches](#8-templates-styles-trend-radar-and-batches)
9. [Your files and privacy](#9-your-files-and-privacy)
10. [Troubleshooting](#10-troubleshooting)
11. [Getting help](#11-getting-help)

## 1. What you need

- **Node.js 22.5 or newer** (developed on Node 25).
- **FFmpeg and ffprobe** on your `PATH`.
- Optional: **yt-dlp** for YouTube, Instagram Reels and TikTok URL import.
- A modern browser (Chrome, Edge, Firefox or Safari). The first render downloads a headless Chrome for Remotion (about 100 MB, once).
- **Platform support**

| Platform | Status | Notes |
| --- | --- | --- |
| macOS (Apple silicon) | Primary, tested | Desktop launcher (`Kumquat.app`) and system-voice DEMO narration work here |
| Linux | Untested by the maintainer | CI runs typecheck, lint, tests and build on Ubuntu; DEMO narration falls back to a synthetic tone |
| Windows | Untested by the maintainer; community install test succeeded | See the Windows notes below; launcher and system-voice DEMO narration are macOS-only |

Everything the browser shows is served by two local processes: the **web UI** (Next.js) and the **worker** (runs long jobs). Both bind to `127.0.0.1` only.

## 2. Install and start

### macOS

```bash
brew install ffmpeg            # optional: brew install yt-dlp
git clone https://github.com/ardakaano/kumquat.git
cd kumquat
npm install                    # first time only
cp .env.example .env           # optional: add your API keys here or in the app
npm run dev                    # web UI + worker on http://127.0.0.1:3000
```

Open <http://127.0.0.1:3000>. Optional: `npm run install:launcher` creates `Kumquat.app` on your Desktop that starts the server and opens the browser. Stop everything with `npm run stop` (macOS/Linux).

If you use the launcher, keep the project folder outside Desktop, Documents and Downloads: macOS privacy protection can block a Finder-launched app from starting the server there.

### Linux

```bash
sudo apt install ffmpeg        # Debian/Ubuntu; optional: pipx install yt-dlp
# Install Node.js 22.5+ (NodeSource or a version manager such as nvm), then:
git clone https://github.com/ardakaano/kumquat.git
cd kumquat
npm install
cp .env.example .env
npm run dev
```

### Windows

Use PowerShell or Windows Terminal. Install Git, Node.js 22.5+ and FFmpeg first:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Gyan.FFmpeg
winget install Git.Git
winget install yt-dlp.yt-dlp   # optional, for YouTube/Reels/TikTok import

git clone https://github.com/ardakaano/kumquat.git
cd kumquat
npm install
copy .env.example .env
npm run dev
```

Open <http://127.0.0.1:3000>. After installing FFmpeg, reopen the terminal so `ffmpeg -version` and `ffprobe -version` work.

Windows notes:

- The desktop launcher (`npm run install:launcher`) is macOS-only.
- DEMO narration has no system voice on Windows; it falls back to a synthetic tone. Add an `ELEVENLABS_API_KEY` for real speech.
- `npm run stop` skips the port lookup on Windows because `lsof` does not exist there; close the server with `Ctrl+C` in its terminal instead.
- If `npm run dev` does not start both processes for any reason, run them in two terminals: `npm run dev:web` and `npm run worker`.
- URL import needs `yt-dlp` on your `PATH`; if it is not found, set `YTDLP_PATH` in `.env` to the full path of `yt-dlp.exe`.

### Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Web UI + worker together |
| `npm run dev:web` / `npm run worker` | Run the two processes separately |
| `npm run stop` | Stop the web UI and worker (uses `lsof` on macOS/Linux) |
| `npm run build && npm start` | Production build and run |
| `npm run demo` | Render a DEMO video from the command line (`npm run demo -- tr samples`) |
| `npm run install:launcher` | Create the macOS desktop app icon |

## 3. First launch: the setup wizard

The first time you open <http://127.0.0.1:3000>, Kumquat starts a short setup wizard instead of the project list:

1. **Welcome** — what Kumquat does and what stays on your machine. Press **Get started**.
2. **System check** — verifies FFmpeg/ffprobe, the worker, Node.js and shows your data folder. If something is missing, the card tells you how to fix it; press **Re-check** after installing. You can continue without FFmpeg, but rendering needs it.
3. **How do you want to work?** — choose **DEMO mode** (free, no keys) or **Connect providers** and paste the API keys you have (each key is saved the moment you press Save; **Test (free)** checks it without spending). You can skip keys entirely.
4. **Defaults for new videos** — default language (English/Türkçe), format (9:16 or 16:9), style and length. These pre-fill every new video and can be changed per video later.
5. **Done** — **Create my first video** opens the New Video wizard, **Try a demo video** builds a ready-to-generate DEMO project, or **Go to Projects**.

You can press **Skip setup** at any time. To open the wizard again later, go to **Settings → Setup wizard**.

## 4. API keys and DEMO mode

Without any keys Kumquat still works: **DEMO mode** renders a real 1080×1920 MP4 using locally generated placeholder art and makes **no paid calls**. On macOS DEMO narration uses the system voice (`say`); elsewhere it is a synthetic tone.

Live output uses these optional providers. You do not need all of them: the writing model is required for Topic to Video, research and copy rewrites; fal.ai for live illustrations; ElevenLabs for live narration and transcription.

| Key | Used for |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude models for scripts, storyboards, research, Polish copy, styles |
| `OPENROUTER_API_KEY` | DeepSeek, MiniMax and other OpenRouter models for the same writing tasks |
| `FAL_KEY` | Illustrations (fal.ai) |
| `ELEVENLABS_API_KEY` | Narration and transcription (ElevenLabs) |
| `TREG_TOKEN` | TikTok trend research in Trend Radar — your own treg.to token (optional) |

Add, replace or remove keys in **Settings → API keys**, or edit `.env` by hand and restart. Keys are written to `.env` (readable only by you), read on the server only, never shown back in the browser, never stored in the database and never logged. Saving a key in Settings makes it active immediately; no restart is needed. Choose the writing provider in **Settings → Models**.

### Local models and other providers

The writing model does not have to be a hosted API:

- **Local model** — a local OpenAI-compatible server such as Ollama (`http://127.0.0.1:11434/v1`), LM Studio (`http://127.0.0.1:1234/v1`), llama.cpp (`http://127.0.0.1:8080/v1`) or vLLM (`http://127.0.0.1:8000/v1`). In **Settings → Models**, choose **Local model**, enter the base URL, press **Discover models** (or type the model ID your server lists) and press **Save changes**. No API key is needed for Ollama, LM Studio or llama.cpp; if your server requires one, save it in the optional local server key field. Local models cost $0 per token.
- **Other providers** — any other OpenAI-compatible API: Groq, Together, Mistral, xAI, DeepSeek direct, OpenAI, or your own hosted endpoint. In **Settings → Models**, choose **Other providers → Add provider** and give it a name, base URL, model ID and prices per 1M tokens, then press **Add provider**. Paste its API key in the key field (saved to `.env` as `KUMQUAT_PROVIDER_<NAME>_API_KEY`; leave it empty for a self-hosted endpoint) and press **Save changes**. One provider is selected as the active one; you can add several and switch between them.

Good to know:

- Web research is available only with Anthropic and OpenRouter. With a local model or another provider, Topic to Video drafts from the model's own knowledge and every factual claim is flagged for you to approve or edit.
- The model must follow JSON instructions. For local models, 7B parameters or more is recommended; slower machines can take a minute or more per call.
- A local or other writing provider replaces only the writing model. Illustrations and narration still use `FAL_KEY` and `ELEVENLABS_API_KEY` (or DEMO mode).
- **Discover models** calls `<base URL>/models` and is free. It sends the saved key only for Kumquat-managed provider keys.

## 5. Make your first video

The fastest start is the free demo: open **Projects** and press **Try the English demo** or **Türkçe demo**. That creates a scripted project with a storyboard already built; open it, press the generate button, confirm the DEMO dialog, and watch the worker render your video. Nothing is billed.

To make your own video, press **New Video** (or follow the wizard steps below):

1. **Mode** — choose how you start:
   - **Script to Video**: paste a finished script. *Keep Original Script* is on by default, so the spoken text is never rewritten.
   - **Topic to Video**: give a topic; the writing model drafts narration and can research the web, citing only sources it actually found.
   - **Document to Video**: upload `.md`, `.txt`, `.pdf` or `.docx`; the text is extracted locally into an editable narration draft. Scanned PDFs need OCR, which is not supported yet.
   - **URL to Video**: paste a public article or a YouTube, Instagram Reels or TikTok link (needs `yt-dlp`). Kumquat never bypasses paywalls or logins; if fetching fails, paste the text.
   - **Audio to Video**: bring your own `.mp3` or `.wav`. Your recording is authoritative and is never replaced by synthetic narration.
2. **Source** — add the text, upload the file or paste the link, then press **Continue**.
3. **Choose the look and sound** — pick style, format, length, captions, language and a narration voice. Turn **DEMO mode** on if you have no keys. You must listen to and confirm a voice before continuing; the content language is required too.
4. **Choose the illustration model** — in DEMO mode the card is free; in live mode choose an image model (each shows its price per image) and confirm it.
5. **Review the narration** — edit the text if needed, then press **Approve script & build storyboard**. This step is free and generates nothing.
6. **Your storyboard is ready** — open the storyboard editor.

Language, voice and illustration model are always chosen by you; generation will not start without them.

## 6. The editor, generation and export

The editor has three panes:

- **Storyboard** — drag scenes to reorder, split or merge scenes, and regenerate a single scene. Each scene has its own visual prompt, transition, motion, style override, duration and optional uploaded image.
- **Preview** — a live Remotion preview with a waveform timeline and safe-area guides.
- **Scene details** — edit the selected scene.

When the storyboard is ready, press the primary button to generate:

- **DEMO projects** open a free DEMO dialog; no provider is called.
- **Live projects** show an itemised cost estimate first. You must approve it and set a **maximum spend**; generation stops before any provider call that would exceed it. Generation needs the worker to be online.

Long jobs show progress and can be cancelled and resumed. If something fails, the error is shown on the project's pipeline panel.

When the render finishes, use **Export** in the editor to download:

- **MP4** (H.264 + AAC, 1080×1920 for 9:16 or 1920×1080 for 16:9, at your chosen frame rate)
- **Subtitles · SRT**
- **Narration audio** (MP3)
- **Job manifest · JSON**
- **Project package · ZIP** (everything needed to archive or share the project)

## 7. Settings

Open **Settings** from the sidebar. Sections:

- **API keys** — add, test and remove provider keys.
- **Models** — writing provider (Anthropic, OpenRouter, a local model or another OpenAI-compatible provider) and model ID, default image model, transcription model. Local and other providers have their own base URL, model, prices and key fields here.
- **Voice** — default voice model, default voice IDs, and which models support audio tags, alignment and how many characters they accept per request.
- **Unit prices** — your own price estimates used for cost previews and reports. Provider billing is the source of truth.
- **Cost ceilings and concurrency** — maximum spend per video and per batch, parallel jobs, image requests in flight.
- **Output** — frame rate, quality (CRF), render threads, music level under voice, film grain.
- **Speaking pace and defaults** — words per minute for English and Türkçe, default language, style, format, length and caption style.

Changes are saved with **Save changes** (or `⌘S` / `Ctrl+S`). If you try to leave with unsaved changes, Kumquat asks whether to save, discard or stay. **Setup wizard** in the page header reopens the first-run wizard.

## 8. Templates, styles, Trend Radar and batches

- **Templates** — six built-in templates pre-fill the wizard (mode, style, language, length, format, captions, hook title). Create your own from a short form, duplicate a built-in, import JSON, export and delete. **Use template** opens the wizard filled in.
- **Style Library** — four built-in styles plus your own. Describe a style in words, let the writing model expand it (one small paid call, only on click), paste or upload JSON, copy an existing style, or pick colours from an image. Edit, duplicate, export or delete your styles.
- **Trend Radar** — optional. Paste your own `TREG_TOKEN`, enter a niche and market; Kumquat fetches TikTok trending searches, hashtags and viral sounds and turns them into grounded video ideas. Reports are kept locally (last 30).
- **Batch from CSV** — create many videos at once with a whole-batch cost preview, a maximum spend, a parallelism limit, per-video progress, retry of failures and an export folder.

## 9. Your files and privacy

Everything lives in the project folder:

```
.env                 your API keys (written by Settings; readable only by you)
data/kumquat.db      SQLite database (projects, scenes, jobs, assets, settings)
data/projects/<id>/  audio, images, render, exports, uploads, references, logs
data/batches/<id>/   exported batch folders
data/logs/           launcher and app logs
```

- There is **no login** and both processes listen on `127.0.0.1` only. Do **not** expose Kumquat to a network or the internet.
- Provider keys are sent only to the provider they belong to; everything else stays local.
- Back up `data/` and `.env` like any project folder.
- `data/` is git-ignored. Demo MP4s are rendered locally and are not committed.

## 10. Troubleshooting

| Problem | Fix |
| --- | --- |
| Sidebar says **Worker offline** | Start everything with `npm run dev`, or run `npm run worker` in a second terminal. Generation and rendering need it. |
| **FFmpeg not found** | Install FFmpeg and reopen the terminal. Check `ffmpeg -version` and `ffprobe -version`. If the binaries live elsewhere, set `FFMPEG_PATH` / `FFPROBE_PATH` in `.env` and restart. |
| First render is slow to start | Remotion downloads a headless Chrome once (about 100 MB). Later renders reuse it. |
| Port 3000 is already in use | Stop the other process (`npm run stop` on macOS/Linux) or start with another port: `PORT=3001 npm run dev` (`$env:PORT=3001; npm run dev` in PowerShell). |
| The macOS launcher does not start the server | Move the project folder out of Desktop, Documents or Downloads (macOS privacy protection) and run `npm run install:launcher` again. |
| DEMO narration is a tone, not speech | Normal outside macOS: there is no system voice. Add `ELEVENLABS_API_KEY` for real narration, or run on macOS. |
| URL import fails | Install `yt-dlp` (or set `YTDLP_PATH`), make sure the link is public, or paste the text manually instead. |
| Scanned PDF gives no text | OCR is not supported yet; paste the text into the narration step. |
| A key is rejected | Paste the key exactly as the provider shows it (no quotes or spaces), then use **Test (free)**. |
| Live generation is greyed out | Language, voice and illustration model must be chosen and confirmed first; generation also needs the worker online. |
| Local model not ready / cannot connect | Make sure the server is running (for example `ollama list`), the base URL is the OpenAI-compatible one (usually ends with `/v1`) and the model ID matches the server. Press **Discover models** to test the connection. |
| Other provider answers 401 or 404 | Check the base URL (usually ends with `/v1`), paste the key in the provider's key field and press Save, then **Save changes**. Some providers need a model ID they actually host. |
| Windows: `npm run dev` fails to start | Run the two processes in separate terminals: `npm run dev:web` and `npm run worker`. Make sure Node.js 22.5+ is on `PATH` (`node -v`). |

## 11. Getting help

- Bugs and feature requests: <https://github.com/ardakaano/kumquat/issues>
- What is built, what is not and what was verified: [status.md](status.md)
- Architecture and decisions: [architecture.md](architecture.md), [decisions.md](decisions.md)
- Security reports: follow [SECURITY.md](../SECURITY.md) instead of opening a public issue.
