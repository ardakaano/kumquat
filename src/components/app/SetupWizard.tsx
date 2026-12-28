"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CircleAlert,
  Clapperboard,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, useApi } from "@/components/common/api";
import { createDemoProject } from "@/components/common/demo";
import { ErrorNote, Field, NativeSelect, Note, Spinner } from "@/components/common/ui";
import { useStyles } from "@/components/common/styles";
import { KEY_FIELDS, KeyField, type KeyStatusName } from "@/components/app/KeyField";
import { FORMATS, LANGUAGES, type AppSettings, type Format, type Language, type StyleId } from "@/shared/types";
import { cn } from "@/lib/utils";

const STEPS = ["Welcome", "System", "Providers", "Defaults", "Done"] as const;
const TOTAL = STEPS.length;

const GUIDE_EN = "https://github.com/ardakaano/kumquat/blob/main/docs/USAGE.md";
const GUIDE_TR = "https://github.com/ardakaano/kumquat/blob/main/docs/USAGE.tr.md";

interface Health {
  ok: boolean;
  node: string;
  platform: string;
  ffmpeg: string | null;
  ffprobe: string | null;
  keys: Record<KeyStatusName, boolean>;
  anyKey: boolean;
  allKeys: boolean;
  worker: { alive: boolean; running: number };
  dataDir: string;
}

interface SettingsPayload {
  settings: AppSettings;
  keys: Record<KeyStatusName, boolean>;
}

interface Prefs {
  language: Language;
  format: Format;
  style: StyleId;
  targetSeconds: number;
}

type Mode = "demo" | "live";
type FinishTarget = "new" | "demo" | "projects";
type Busy = FinishTarget | "next" | null;

function pickPrefs(settings: AppSettings): Prefs {
  const { language, format, style, targetSeconds } = settings.defaults;
  return { language, format, style: style as StyleId, targetSeconds };
}

function platformLabel(platform: string) {
  const [os, arch] = platform.split("/");
  const name = os === "darwin" ? "macOS" : os === "win32" ? "Windows" : os === "linux" ? "Linux" : os;
  return arch ? `${name} (${arch})` : name;
}

function ffmpegHint(platform: string) {
  if (platform.startsWith("win32")) return "Install it with winget install Gyan.FFmpeg, then reopen the terminal and restart Kumquat.";
  if (platform.startsWith("darwin")) return "Install it with brew install ffmpeg, then press Re-check.";
  return "Install it with sudo apt install ffmpeg, then press Re-check.";
}

function CheckRow({ ok, title, children, hint }: { ok: boolean; title: string; children?: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-xl border border-border bg-background px-4 py-3">
      {ok ? (
        <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-success" aria-hidden />
      ) : (
        <CircleAlert className="mt-0.5 size-4.5 shrink-0 text-warning" aria-hidden />
      )}
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-foreground">{title}</div>
        {children ? <div className="mt-0.5 break-words text-[12px] leading-relaxed text-muted-foreground">{children}</div> : null}
        {hint ? <div className="mt-1.5 rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-[12px] leading-relaxed text-warning">{hint}</div> : null}
      </div>
    </li>
  );
}

export function SetupWizard() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [modeChoice, setModeChoice] = useState<Mode | null>(null);
  const [draftPrefs, setDraftPrefs] = useState<Prefs | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);

  const health = useApi<Health>("/api/health", { interval: 5000 });
  const settingsApi = useApi<SettingsPayload>("/api/settings");
  const { styles: styleList } = useStyles();

  const h = health.data;
  const savedPrefs = settingsApi.data ? pickPrefs(settingsApi.data.settings) : null;
  const prefs = draftPrefs ?? savedPrefs;
  const mode: Mode = modeChoice ?? (h?.anyKey ? "live" : "demo");
  const prefsDirty = Boolean(savedPrefs && prefs && JSON.stringify(savedPrefs) !== JSON.stringify(prefs));
  const prefsInvalid = Boolean(prefs && (!Number.isFinite(prefs.targetSeconds) || prefs.targetSeconds < 10 || prefs.targetSeconds > 300));
  const connected = h ? Object.values(h.keys).filter(Boolean).length : 0;

  function go(next: number) {
    setError(null);
    setStep(Math.max(0, Math.min(TOTAL - 1, next)));
  }

  function updatePrefs(patch: Partial<Prefs>) {
    if (!prefs) return;
    setDraftPrefs({ ...prefs, ...patch });
  }

  async function savePrefs(): Promise<boolean> {
    if (!settingsApi.data || !prefs || prefsInvalid) return false;
    if (!prefsDirty) return true;
    await api<SettingsPayload>("/api/settings", {
      method: "PUT",
      json: { ...settingsApi.data.settings, defaults: { ...settingsApi.data.settings.defaults, ...prefs } },
    });
    await settingsApi.refresh();
    return true;
  }

  async function next() {
    if (step === 3) {
      setBusy("next");
      setError(null);
      try {
        if (!(await savePrefs())) {
          if (prefsInvalid) setError("Default length must be between 10 and 300 seconds.");
          else if (settingsApi.error) setError(`Could not load settings: ${settingsApi.error}`);
          return;
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save the defaults");
        return;
      } finally {
        setBusy(null);
      }
    }
    go(step + 1);
  }

  async function finish(target: FinishTarget) {
    setBusy(target);
    setError(null);
    try {
      if (prefsDirty && !(await savePrefs())) {
        setError("Could not save the defaults. Go back to Defaults and check the values.");
        return;
      }
      await api("/api/onboarding", { method: "POST", json: { completed: true } });
      if (target === "demo") {
        const language = prefs?.language ?? "en";
        const id = await createDemoProject(language);
        router.push(`/projects/${id}`);
        return;
      }
      router.push(target === "new" ? "/new" : "/projects");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Setup could not be completed";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(null);
    }
  }

  const title = (
    <div>
      <div className="eyebrow mb-2">Setup · {step + 1} of {TOTAL}</div>
      <h1 className="display text-[32px] leading-[1.08] sm:text-[38px]">
        {["Welcome to Kumquat", "System check", "How do you want to work?", "Defaults for new videos", "You're all set"][step]}
      </h1>
    </div>
  );

  return (
    <div className="relative min-h-dvh overflow-hidden bg-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-70"
        style={{ background: "radial-gradient(60% 100% at 50% 0%, color-mix(in oklch, var(--primary) 22%, transparent), transparent 70%)" }}
      />
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[860px] flex-col px-5 py-7 sm:px-8 lg:py-10">
        <header className="flex items-center justify-between gap-4">
          <Link href="/projects" aria-label="Kumquat home" className="inline-flex">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/kumquat-logo-on-dark.svg" alt="Kumquat" className="h-9 w-auto" />
          </Link>
          {step < TOTAL - 1 ? (
            <button type="button" onClick={() => void finish("projects")} disabled={busy !== null} className="text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50">
              {busy === "projects" ? "Skipping…" : "Skip setup"}
            </button>
          ) : null}
        </header>

        <div className="mt-7">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="eyebrow">First-run setup</span>
            <span>{STEPS[step]}</span>
          </div>
          <div className="mt-2 grid grid-cols-5 gap-1.5" role="progressbar" aria-label="Setup progress" aria-valuemin={1} aria-valuemax={TOTAL} aria-valuenow={step + 1}>
            {STEPS.map((label, i) => (
              <span key={label} className={cn("h-1 rounded-full transition-colors", i <= step ? "bg-primary" : "bg-border")} />
            ))}
          </div>
        </div>

        <main className="flex flex-1 items-start py-7 sm:items-center">
          <section className="panel w-full p-5 sm:p-8" aria-label="Setup wizard">
            {title}
            <div className="mt-6">
              {step === 0 ? (
                <div className="space-y-5">
                  <p className="max-w-xl text-[14px] leading-relaxed text-muted-foreground">
                    From words to editorial films. Turn a script, a topic, a document, an article or your own recording into a finished short-form video, with you in control of every step.
                  </p>
                  <ul className="grid gap-3">
                    {[
                      { icon: ShieldCheck, title: "Local-first", body: "Projects, keys and files stay on this computer. No account and no cloud login." },
                      { icon: Sparkles, title: "Start free in DEMO mode", body: "No API keys needed. Build a real video locally; paid providers are never called." },
                      { icon: Wallet, title: "You approve every cost", body: "You see an estimate and set a maximum spend before any paid generation starts." },
                    ].map(({ icon: Icon, title: t, body }) => (
                      <li key={t} className="flex items-start gap-3 rounded-xl border border-border bg-background px-4 py-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-panel">
                          <Icon className="size-4 text-lilac" aria-hidden />
                        </span>
                        <div>
                          <div className="text-[13.5px] font-medium">{t}</div>
                          <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{body}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Button size="lg" onClick={() => go(1)}>
                      Get started <ArrowRight data-icon="inline-end" />
                    </Button>
                    <span className="text-[12px] text-muted-foreground">Takes about a minute. Everything can be changed later in Settings.</span>
                  </div>
                </div>
              ) : null}

              {step === 1 ? (
                <div className="space-y-5">
                  <p className="max-w-xl text-[13.5px] leading-relaxed text-muted-foreground">
                    Kumquat renders video with FFmpeg and runs long jobs in a background worker. Let&apos;s make sure both are ready.
                  </p>
                  {health.error ? <ErrorNote>Could not reach the local API: {health.error}</ErrorNote> : null}
                  {!h ? (
                    <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Spinner /> Checking your system…</div>
                  ) : (
                    <ul className="space-y-2.5">
                      <CheckRow
                        ok={Boolean(h.ffmpeg && h.ffprobe)}
                        title={h.ffmpeg && h.ffprobe ? `FFmpeg ${h.ffmpeg} · ffprobe ${h.ffprobe}` : "FFmpeg or ffprobe not found"}
                        hint={h.ffmpeg && h.ffprobe ? undefined : `${ffmpegHint(h.platform)} Already installed? Point FFMPEG_PATH and FFPROBE_PATH at the binaries in .env.`}
                      >
                        {h.ffmpeg && h.ffprobe ? "Used for narration timing, audio mixing, rendering and validation." : "Rendering videos needs both tools on your PATH."}
                      </CheckRow>
                      <CheckRow
                        ok={h.worker.alive}
                        title={h.worker.alive ? (h.worker.running ? `Worker online · ${h.worker.running} running` : "Worker online") : "Worker offline"}
                        hint={h.worker.alive ? undefined : "Start Kumquat with npm run dev. If the web UI is already running in another terminal, start just the worker with npm run worker."}
                      >
                        {h.worker.alive ? "Generation and rendering jobs run in the worker." : "Generation and rendering jobs cannot start until the worker is running."}
                      </CheckRow>
                      <CheckRow ok title={`Node.js ${h.node}`}>
                        {platformLabel(h.platform)} · Kumquat needs Node.js 22.5 or newer.
                      </CheckRow>
                      <CheckRow ok title="Data folder">
                        <span className="font-mono text-[11.5px] break-all">{h.dataDir}</span> — your database, projects and caches live here.
                      </CheckRow>
                    </ul>
                  )}
                  {h && !h.ok ? (
                    <Note tone="warn">You can finish setup without FFmpeg, but rendering a video will not work until it is installed.</Note>
                  ) : null}
                </div>
              ) : null}

              {step === 2 ? (
                <div className="space-y-5">
                  <p className="max-w-xl text-[13.5px] leading-relaxed text-muted-foreground">
                    DEMO mode is free and needs no keys. Add provider keys when you want live writing, illustrations and narration. You can change this any time in Settings.
                  </p>
                  <div role="radiogroup" aria-label="Setup mode" className="grid gap-3 sm:grid-cols-2">
                    {([
                      { id: "demo" as const, icon: Sparkles, title: "DEMO mode", badge: "Free · no keys", body: "Build complete videos locally without API keys. Nothing is sent to a paid provider." },
                      { id: "live" as const, icon: KeyRound, title: "Connect providers", badge: "Live", body: "Write with Claude or OpenRouter, illustrate with fal.ai and narrate with ElevenLabs. You pay providers directly." },
                    ]).map(({ id, icon: Icon, title: t, badge, body }) => {
                      const selected = mode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setModeChoice(id)}
                          className={cn(
                            "rounded-xl border p-4 text-left transition-colors",
                            selected ? "border-primary bg-primary/10" : "border-border bg-background hover:border-primary/50",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 text-[14px] font-semibold">
                              <Icon className={cn("size-4", selected ? "text-lilac" : "text-muted-foreground")} aria-hidden />
                              {t}
                            </span>
                            <span className="rounded-md border border-border bg-panel px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{badge}</span>
                          </div>
                          <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{body}</p>
                        </button>
                      );
                    })}
                  </div>

                  {mode === "live" ? (
                    <div className="space-y-3">
                      <div className="grid gap-3 lg:grid-cols-2">
                        {KEY_FIELDS.map((f) => (
                          <KeyField key={f.name} name={f.name} logo={f.logo} set={Boolean(h?.keys[f.status])} usedFor={f.usedFor} onChanged={() => void health.refresh()} />
                        ))}
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                        Each key is written to <span className="font-mono">.env</span> in the project folder (readable only by you) the moment you press Save, and is never shown again. You do not need all of them: for example, a writing key plus fal.ai and ElevenLabs covers a fully live video. To write with a local model (Ollama, LM Studio, llama.cpp) or another OpenAI-compatible provider instead, leave the writing keys empty and pick it later in Settings → Models.
                      </p>
                    </div>
                  ) : (
                    <Note>
                      DEMO mode narrates with the macOS system voice when available; on Windows and Linux it falls back to a synthetic tone. Illustrations are local placeholder art. You can add keys later in Settings → API keys.
                    </Note>
                  )}
                </div>
              ) : null}

              {step === 3 ? (
                <div className="space-y-5">
                  <p className="max-w-xl text-[13.5px] leading-relaxed text-muted-foreground">
                    These values pre-fill every new video. You can still change them per video, and edit the defaults later in Settings.
                  </p>
                  {settingsApi.error ? <ErrorNote>Could not load settings: {settingsApi.error}</ErrorNote> : null}
                  {!prefs ? (
                    settingsApi.error ? (
                      <Button variant="outline" size="sm" onClick={() => void settingsApi.refresh()}>Try again</Button>
                    ) : (
                      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Spinner /> Loading settings…</div>
                    )
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Default language" htmlFor="setup-language">
                        <NativeSelect id="setup-language" value={prefs.language} onChange={(e) => updatePrefs({ language: e.target.value as Language })}>
                          {LANGUAGES.map((l) => <option key={l} value={l}>{l === "tr" ? "Türkçe" : "English"}</option>)}
                        </NativeSelect>
                      </Field>
                      <Field label="Default format" htmlFor="setup-format">
                        <NativeSelect id="setup-format" value={prefs.format} onChange={(e) => updatePrefs({ format: e.target.value as Format })}>
                          {FORMATS.map((f) => <option key={f} value={f}>{f === "9:16" ? "9:16 vertical" : "16:9 wide"}</option>)}
                        </NativeSelect>
                      </Field>
                      <Field label="Default style" htmlFor="setup-style">
                        <NativeSelect id="setup-style" value={prefs.style} onChange={(e) => updatePrefs({ style: e.target.value as StyleId })}>
                          {styleList.map((s) => <option key={s.id} value={s.id}>{s.name}{s.custom ? " (yours)" : ""}</option>)}
                        </NativeSelect>
                      </Field>
                      <Field label="Default length (seconds)" htmlFor="setup-length" hint="Between 10 and 300 seconds.">
                        <Input
                          id="setup-length"
                          type="number"
                          inputMode="numeric"
                          min={10}
                          max={300}
                          value={Number.isFinite(prefs.targetSeconds) ? prefs.targetSeconds : ""}
                          onChange={(e) => updatePrefs({ targetSeconds: e.target.value === "" ? NaN : Number(e.target.value) })}
                        />
                      </Field>
                    </div>
                  )}
                  {prefsInvalid ? <Note tone="warn">Default length must be between 10 and 300 seconds.</Note> : null}
                </div>
              ) : null}

              {step === 4 ? (
                <div className="space-y-5">
                  <p className="max-w-xl text-[13.5px] leading-relaxed text-muted-foreground">
                    Setup is complete. Here is what Kumquat will use. You can reopen this wizard any time from Settings.
                  </p>
                  <ul className="space-y-2.5">
                    <CheckRow ok={mode === "demo" || connected > 0} title={mode === "demo" ? "DEMO mode · free, no keys" : connected > 0 ? `Live providers · ${connected} key${connected === 1 ? "" : "s"} saved` : "Live providers · no keys saved yet"}>
                      {mode === "demo"
                        ? "Videos render locally with placeholder art and no paid calls. Add keys whenever you want in Settings → API keys."
                        : connected > 0
                          ? "You can add or remove keys any time in Settings → API keys."
                          : "You can still finish and use DEMO mode; add keys in Settings → API keys when you are ready."}
                    </CheckRow>
                    {prefs ? (
                      <CheckRow ok title={`Defaults · ${prefs.language === "tr" ? "Türkçe" : "English"} · ${prefs.format} · ${prefs.targetSeconds} s`}>
                        Style: {styleList.find((s) => s.id === prefs.style)?.name ?? prefs.style}
                      </CheckRow>
                    ) : null}
                    {h ? (
                      <CheckRow ok={Boolean(h.ffmpeg && h.ffprobe && h.worker.alive)} title="System">
                        FFmpeg {h.ffmpeg ?? "missing"} · Worker {h.worker.alive ? "online" : "offline"}
                      </CheckRow>
                    ) : null}
                  </ul>
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <Button size="lg" disabled={busy !== null} onClick={() => void finish("new")}>
                      {busy === "new" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Clapperboard data-icon="inline-start" />}
                      {busy === "new" ? "Preparing…" : "Create my first video"}
                    </Button>
                    <Button variant="outline" size="lg" disabled={busy !== null} onClick={() => void finish("demo")}>
                      {busy === "demo" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Sparkles data-icon="inline-start" />}
                      {busy === "demo" ? "Creating…" : "Try a demo video"}
                    </Button>
                    <Button variant="ghost" disabled={busy !== null} onClick={() => void finish("projects")}>
                      {busy === "projects" ? "Opening…" : "Go to Projects"}
                    </Button>
                  </div>
                  <div className="rounded-xl border border-border bg-background px-4 py-3">
                    <div className="flex items-center gap-2 text-[13px] font-medium"><BookOpen className="size-4 text-lilac" aria-hidden /> Need a walkthrough?</div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                      The user guide covers install, API keys, making your first video, exports and troubleshooting.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
                      <a className="text-lilac underline underline-offset-2 hover:text-primary" href={GUIDE_EN} target="_blank" rel="noreferrer">Read the guide (English)</a>
                      <a className="text-lilac underline underline-offset-2 hover:text-primary" href={GUIDE_TR} target="_blank" rel="noreferrer">Kullanım kılavuzu (Türkçe)</a>
                    </div>
                  </div>
                </div>
              ) : null}

              {error ? <div className="mt-5"><ErrorNote>{error}</ErrorNote></div> : null}
            </div>

            {step > 0 && step < 4 ? (
              <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                <Button variant="outline" onClick={() => go(step - 1)} disabled={busy !== null}>
                  <ArrowLeft data-icon="inline-start" /> Back
                </Button>
                <div className="flex items-center gap-2">
                  {step === 1 ? (
                    <Button variant="ghost" onClick={() => void health.refresh()} disabled={health.loading}>
                      <RefreshCw className={cn("size-3.5", health.loading && "animate-spin")} data-icon="inline-start" /> Re-check
                    </Button>
                  ) : null}
                  <Button onClick={() => void next()} disabled={busy !== null || (step === 3 && (!prefs || prefsInvalid))}>
                    {busy === "next" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
                    {busy === "next" ? "Saving…" : "Continue"} <ArrowRight data-icon="inline-end" />
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        </main>

        <footer className="text-center text-[11.5px] text-muted-foreground sm:text-left">
          Local-first · your material stays on this computer. Kumquat has no login — do not expose it to a network.
        </footer>
      </div>
    </div>
  );
}
