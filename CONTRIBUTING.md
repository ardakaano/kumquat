# Contributing to Kumquat

Thanks for taking the time to help. Bug reports, fixes, docs and new providers or styles are all welcome.

By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). For security issues, do **not** open a public issue — follow [SECURITY.md](SECURITY.md).

## Good first steps

1. Check the existing issues and pull requests before starting, so we do not duplicate work.
2. For anything larger than a small fix, open an issue first and describe the problem and the approach you have in mind.
3. Keep pull requests focused on one change. Small and reviewable beats large and perfect.

## Development setup

Requirements are the same as in the [README](README.md#requirements): Node.js 22.5+, FFmpeg/ffprobe, and optionally `yt-dlp` for social URL imports.

```bash
git clone https://github.com/ardakaano/kumquat.git
cd kumquat
npm install
cp .env.example .env   # optional; DEMO mode works without any key
npm run dev            # web UI + worker on http://127.0.0.1:3000
```

No API keys are needed to develop: DEMO mode exercises the whole pipeline locally without paid calls. On macOS it uses the system voice (`say`); elsewhere it falls back to a synthetic tone.

## Checks to run before opening a pull request

| Command | Notes |
|---|---|
| `npm run typecheck` | Runs `next typegen`, then `tsc --noEmit`. On a fresh clone, plain `tsc` fails until the Next.js route types have been generated. |
| `npm run lint` | ESLint. Warnings are fine; errors are not. Local runtime folders (`data/`, `.next/`, `test-results/`) are ignored by design. |
| `npm test` | Vitest unit and integration tests. They use a temporary data directory and never touch your `.env` or `data/`. |
| `npm run build` | Production build. |
| `npm run test:e2e` | Optional browser tests (Playwright + installed Google Chrome); starts its own dev server if none is running, with provider keys blanked and a throwaway env file so your real `.env` is never used. `E2E_GENERATE=1 npm run test:e2e` adds the slow full DEMO render (about 3–4 minutes). |

CI runs typecheck, lint, tests and build on Ubuntu with Node 22. Tests that need the macOS `say` voice are skipped there.

## Where things live

Read [docs/architecture.md](docs/architecture.md) for the full picture and [docs/decisions.md](docs/decisions.md) for the reasoning behind the unusual parts.

- `src/shared/` — pure logic shared by the UI, worker and Remotion: script normalisation, verbatim proof, captions, timing, costs, state, style input. **Keep this folder free of I/O.**
- `src/lib/` — server-side logic: SQLite (`db/`), provider adapters (`providers/`), pipeline steps (`pipeline/`), importers (`importers/`), service layer (`projects.ts`, `batch.ts`), FFmpeg and file helpers.
- `src/app/api/` — thin Next.js route handlers over the service layer. Every handler goes through `handle()` in `src/lib/api.ts`, which enforces the localhost/Host and cross-site guards and maps errors.
- `src/remotion/` — the single Remotion composition used for both the in-browser preview and the final render.
- `src/worker/` — the separate Node process that claims jobs from SQLite and runs long pipeline work.
- `src/app/`, `src/components/` — UI.
- `tests/` — Vitest suites in `tests/*.test.ts`, browser tests in `tests/e2e/`.

## Conventions worth knowing

- **TypeScript strict mode.** Validate every external boundary with Zod: request bodies, provider responses, imported/style JSON.
- **Secrets stay server-side.** API keys live in `.env` only (written with mode `600`), are never stored in SQLite, never returned to the browser and never logged. Pass provider errors through `redact()` before they reach a user or a log.
- **Spoken text is sacred.** Storyboard building must prove `verifyVerbatim(script, scenes)` before saving; never silently rewrite the user's script.
- **Staleness is derived, not stored.** If you add an input that affects a stage, add it to that stage's hash in `src/shared/render.ts` or the relevant hash helper instead of marking things stale by hand.
- **Every paid call is budget-guarded.** Price comes from Settings, the ceiling is checked before the call, and the provider-call cache prevents double charges on resume.
- **Local-only by default.** Do not bind the server to all interfaces, add open CORS headers, or weaken the Host/Origin checks in `src/lib/api.ts` without a security discussion first.
- **Database changes are migrations.** Add a new numbered migration in `src/lib/db/index.ts`; never rewrite an existing one.
- **Docs.** If behaviour, default prices or limitations change, update the relevant file in `docs/` and, when user-facing, the README.

## Adding things

- **A provider or model:** implement the interface in `src/lib/providers/types.ts`, add the adapter, register it in `registry.ts`, surface its prices/capabilities in Settings, and add mocked-HTTP tests (no real network in tests).
- **An input or importer:** keep extraction separate from narration; return warnings rather than guessing; respect robots.txt and refuse private addresses; add tests in `tests/importers.test.ts`.
- **A style:** built-in styles are code in `src/shared/styles.ts`; user styles live in SQLite and can be added through the UI without code changes.

## Reporting bugs

Use the issue templates. A useful bug report includes:

- what you expected and what happened instead,
- the exact steps to reproduce (input mode, DEMO or live, model selected),
- your OS, Node version, and whether it happens on `main`,
- relevant lines from the terminal or `~/Library/Logs/Kumquat/app.log` (launcher) or `data/logs/app.log` — **with API keys and private text removed**.

## Licensing

Kumquat is [MIT licensed](LICENSE). By submitting a pull request you agree that your contribution is provided under the same licence. No CLA is required.
