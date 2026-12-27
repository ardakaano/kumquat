# Security Policy

## Supported versions

Kumquat is pre-1.0. Security fixes land on the `main` branch; no older release lines are maintained.

## Reporting a vulnerability

**Please do not open a public issue for a security problem.**

Report it privately through GitHub's [private vulnerability reporting](https://github.com/ardakaano/kumquat/security/advisories/new) (the **Security → Report a vulnerability** button on the repository page).

Please include:

- a description of the issue and its impact,
- the affected file or route, and the version or commit you tested,
- minimal reproduction steps, ideally against a throwaway project with **dummy keys and no personal data**,
- any suggested fix you have in mind.

You can expect an initial acknowledgement within a few days. Please give the maintainer a reasonable window to investigate and ship a fix before disclosing publicly. Credit is given in the advisory unless you prefer otherwise.

## Kumquat's security model

Kumquat is a **single-user, local-first desktop-style app**, not a hosted service:

- The web UI and API bind to `127.0.0.1` by default and are meant to be reached only from the same machine.
- There is **no user account system, no authentication and no authorization**. Anyone and anything that can reach the port, and any process running as your OS user, is effectively the user.
- API routes go through `handle()` (`src/lib/api.ts`), which rejects requests whose `Host` header is not a loopback host and rejects cross-site browser requests (`Origin` / `Sec-Fetch-Site`). This is a DNS-rebinding and CSRF defence, **not** an authentication layer.
- API keys are read on the server only. When saved from Settings they are written to `.env` with mode `600`; they are not stored in SQLite, not returned to the browser and not logged. Provider errors are passed through `redact()`.
- Imported web pages, documents, uploaded audio and provider responses are treated as untrusted input. URL import validates every resolved address (including redirects), refuses private/link-local networks and honours `robots.txt` for ordinary articles.
- Render assets are served through a short-lived loopback server on a random port with a per-render token, only while a render is running.

**Do not expose Kumquat to the internet or an untrusted LAN**, for example with a reverse proxy, port forwarding, ngrok-style tunnels, or by overriding `HOST`. Doing so removes the only protections there are.

## In scope

Examples of issues worth reporting:

- bypassing the `Host`/`Origin` checks, or another site being able to drive the local API (CSRF, DNS rebinding),
- leaking an API key to the browser, database, logs, error messages or traces,
- SSRF or local-file read via URL/document import, the media route, uploads, project packaging or render assets (path traversal),
- command or argument injection through FFmpeg, `yt-dlp`, `say` or launcher scripts,
- cross-site scripting in the UI, exported files or generated documents,
- spending-cap bypasses or provider-call cache flaws that cause unintended paid calls.

## Out of scope

- Missing authentication or multi-user isolation on a deliberately local-only server (see the model above),
- an attacker who already has your OS account, filesystem access, or your `.env` keys,
- denial of service against your own local machine (very large uploads, long renders, expensive prompts that you confirmed),
- vulnerabilities that only exist in third-party services (Claude, fal.ai, ElevenLabs, GitHub, etc.) or in dependencies without a reachable path in Kumquat — report those upstream, but a short note to us is welcome,
- prompt-injection content in imported text that is shown to you as text or passed to a model on your explicit action, unless it crosses into one of the issues above.
