"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Check,
  FileText,
  FileUp,
  Globe,
  History,
  Lightbulb,
  Loader2,
  Lock,
  LockOpen,
  Sparkles,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiFailure, useApi } from "@/components/common/api";
import type { Bundle } from "@/components/common/types";
import { Bar } from "@/components/common/Bar";
import { ErrorNote, Field, NativeSelect, Note, PageHeader, Segmented } from "@/components/common/ui";
import { LanguageConfirm, VoicePicker } from "@/components/common/Confirmations";
import { ImageModelPicker } from "@/components/common/ImageModelPicker";
import { CaptionDesigner } from "@/components/common/CaptionDesigner";
import { useTemplates } from "@/components/common/templates";
import { useStyles } from "@/components/common/styles";
import { Dropzone } from "./Dropzone";
import { RewriteDialog } from "./RewriteDialog";
import { StylePicker } from "./StylePicker";
import { cn } from "@/lib/utils";
import { formatDuration, formatUsd } from "@/shared/format";
import { estimateSpeakingMs, countWords, findTags, normalizeScript } from "@/shared/script";
import { SAMPLE_SCRIPTS } from "@/shared/samples";
import { approxSceneCount } from "@/shared/image-models";
import { activeScriptModel } from "@/shared/llm-models";
import { templateById } from "@/shared/templates";
import { getPreset } from "@/shared/styles";
import { CAPTION_STYLES, type AppSettings, type CaptionLook, type CaptionStyle, type Format, type InputMode, type Language, type StyleId } from "@/shared/types";

const STEPS = ["Mode", "Source", "Settings", "Illustrations", "Script", "Storyboard"] as const;

const MODES: { id: InputMode; icon: typeof FileText; title: string; blurb: string; badge?: string }[] = [
  { id: "script", icon: FileText, title: "Script to Video", blurb: "Paste a finished script. It stays word for word; Kumquat only splits it into scenes and writes visual directions.", badge: "Start here" },
  { id: "topic", icon: Lightbulb, title: "Topic to Video", blurb: "Give a topic and angle. The writing model drafts the narration, optionally researching with sources you can verify." },
  { id: "document", icon: FileUp, title: "Document to Video", blurb: "Upload .md, .txt, .pdf or .docx. You review an editable narration draft before anything is spoken." },
  { id: "url", icon: Globe, title: "URL to Video", blurb: "Paste a public article, YouTube, Instagram Reels or TikTok link. Kumquat extracts the text, never bypasses paywalls, and drafts narration for approval." },
  { id: "audio", icon: AudioLines, title: "Audio to Video", blurb: "Bring your own .mp3 or .wav. Your recording is used as-is: no synthetic narration is generated." },
];

const CAPTION_LABEL: Record<CaptionStyle, string> = {
  auto: "Automatic (follows the style)",
  phrase: "Phrase with highlighted word",
  word: "One word at a time",
  classic: "Classic subtitles",
  off: "No captions",
};

interface Form {
  mode: InputMode | null;
  language: Language;
  style: StyleId;
  format: Format;
  targetSeconds: number;
  demo: boolean;
  captionStyle: CaptionStyle;
  captionLook: CaptionLook;
  hookTitle: boolean;
  music: boolean;
  voiceId: string;
  voiceLabel: string;
  languageConfirmed: boolean;
  voiceConfirmed: boolean;
  imageModel: string;
  imageModelConfirmed: boolean;
  script: string;
  keepScript: boolean;
  topic: string;
  angle: string;
  audience: string;
  thesis: string;
  references: string;
  research: boolean;
  url: string;
  manualText: string;
  transcript: string;
}

const INITIAL: Form = {
  mode: null,
  language: "en",
  style: "sketchy-halftone",
  format: "9:16",
  targetSeconds: 45,
  demo: true,
  captionStyle: "auto",
  captionLook: {},
  hookTitle: false,
  music: false,
  voiceId: "",
  voiceLabel: "",
  languageConfirmed: false,
  voiceConfirmed: false,
  imageModel: "",
  imageModelConfirmed: false,
  script: "",
  keepScript: true,
  topic: "",
  angle: "",
  audience: "",
  thesis: "",
  references: "",
  research: false,
  url: "",
  manualText: "",
  transcript: "",
};

interface Health {
  keys: { anthropic: boolean; openrouter: boolean; fal: boolean; elevenlabs: boolean };
  allKeys: boolean;
  anyKey: boolean;
  writing?: { provider: string; providerLabel: string; label: string; ready: boolean; keyName: string; keyRequired: boolean; configured: boolean };
}

function Stepper({ step, max, onGo }: { step: number; max: number; onGo: (n: number) => void }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2" aria-label="Progress">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const done = n < step;
        const active = n === step;
        const reachable = n <= max;
        return (
          <li key={label} className="flex items-center gap-2">
            <button
              type="button"
              disabled={!reachable || active}
              onClick={() => onGo(n)}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                active && "border-primary bg-primary/15 text-lilac",
                done && "border-border bg-panel text-foreground hover:border-primary/50",
                !active && !done && "border-border text-muted-foreground",
              )}
            >
              <span className={cn("grid size-4 place-items-center rounded-full text-[10px]", active ? "bg-primary text-primary-foreground" : done ? "bg-success/80 text-background" : "bg-muted")}>
                {done ? <Check className="size-2.5" strokeWidth={3} /> : n}
              </span>
              {label}
            </button>
            {n < STEPS.length ? <span className="h-px w-4 bg-border" aria-hidden /> : null}
          </li>
        );
      })}
    </ol>
  );
}

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "warn" | "ok" }) {
  return (
    <div className="rounded-xl border border-border bg-background px-3.5 py-2.5">
      <div className="eyebrow">{label}</div>
      <div className={cn("mt-1 text-[15px] font-semibold tabular-nums", tone === "warn" && "text-warning", tone === "ok" && "text-success")}>{value}</div>
    </div>
  );
}

export function NewVideoWizard() {
  const router = useRouter();
  const params = useSearchParams();
  const [step, setStep] = useState(1);
  const [maxStep, setMaxStep] = useState(1);
  const [f, setF] = useState<Form>(INITIAL);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [scriptDraft, setScriptDraft] = useState("");
  const [rewrite, setRewrite] = useState<"polish" | "fit" | null>(null);
  const idRef = useRef<string | null>(null);
  const demoTouched = useRef(false);
  const booted = useRef(false);

  const upd = useCallback((p: Partial<Form>) => setF((s) => ({ ...s, ...p })), []);
  useStyles();
  const { loading: templatesLoading } = useTemplates();
  const { data: health } = useApi<Health>("/api/health");
  const { data: settingsData } = useApi<{ settings: AppSettings }>("/api/settings");
  const settings = settingsData?.settings;
  const scriptModel = settings ? activeScriptModel(settings) : null;
  const scriptKey = scriptModel?.keyName ?? "ANTHROPIC_API_KEY";
  const scriptProviderName = scriptModel?.providerLabel ?? "Anthropic";
  const scriptKeyOk = Boolean(health?.writing?.ready);
  // What to tell the user when the writing provider is not ready: a missing key, or a local/custom provider that still needs its URL and model.
  const scriptMissingLabel = health?.writing ? (health.writing.keyRequired ? health.writing.keyName : `${health.writing.providerLabel} setup`) : scriptKey;

  const wpm = settings ? (f.language === "tr" ? settings.speaking.wpmTr : settings.speaking.wpmEn) : f.language === "tr" ? 135 : 150;

  // one-time boot: template/style/mode from the URL, or resume a draft
  useEffect(() => {
    if (booted.current || !settings || !health) return;
    const templateParam = params.get("template");
    const tpl = templateById(templateParam);
    // Custom templates come from /api/templates; wait for that list before deciding the URL has no template.
    if (templateParam && !tpl && templatesLoading) return;
    booted.current = true;
    const next: Partial<Form> = {
      language: settings.defaults.language,
      style: settings.defaults.style,
      format: settings.defaults.format,
      targetSeconds: settings.defaults.targetSeconds,
      captionStyle: settings.defaults.captionStyle,
      demo: !health.allKeys,
    };
    if (tpl) Object.assign(next, { mode: tpl.mode, language: tpl.language, style: tpl.style, format: tpl.format, targetSeconds: tpl.targetSeconds, captionStyle: tpl.captionStyle, hookTitle: tpl.hookTitle });
    const styleParam = params.get("style");
    if (styleParam && /^[a-z0-9][a-z0-9-]{1,47}$/.test(styleParam)) next.style = styleParam as StyleId;
    const modeParam = params.get("mode");
    if (modeParam && MODES.some((m) => m.id === modeParam)) next.mode = modeParam as InputMode;
    setF((s) => ({ ...s, ...next }));
    if (tpl || next.mode) {
      setStep(2);
      setMaxStep(2);
    }
    const resume = params.get("project");
    if (resume) {
      api<Bundle>(`/api/projects/${resume}`)
        .then((b) => {
          idRef.current = b.project.id;
          setBundle(b);
          const p = b.project;
          setF((s) => ({
            ...s,
            mode: p.mode,
            language: p.language,
            style: p.style,
            format: p.format,
            targetSeconds: p.targetSeconds,
            demo: p.demo,
            captionStyle: p.options.captionStyle,
            captionLook: p.options.captionLook ?? {},
            hookTitle: p.options.hookTitle,
            music: p.options.music.enabled,
            voiceId: p.options.voiceId,
            voiceLabel: p.options.voiceLabel,
            languageConfirmed: p.options.languageConfirmed,
            voiceConfirmed: p.options.voiceConfirmed,
            imageModel: p.options.imageModel,
            imageModelConfirmed: Boolean(p.options.imageModel),
            script: p.mode === "script" ? p.scriptText : s.script,
            keepScript: p.keepScript,
            topic: p.source.topic ?? "",
            angle: p.source.angle ?? "",
            audience: p.source.audience ?? "",
            thesis: p.source.thesis ?? "",
            references: (p.source.references ?? []).join("\n"),
            research: Boolean(p.source.research),
            url: p.source.url ?? "",
            transcript: p.source.transcriptText ?? "",
          }));
          const o = p.options;
          const needsSettings = !o.languageConfirmed || (p.mode !== "audio" && !o.voiceConfirmed);
          const needsModel = !p.demo && !o.imageModel;
          const hasSource = Boolean(p.scriptText || p.source.extractedText || p.source.topic);
          const target = b.scenes.length ? 6 : !hasSource ? 2 : needsSettings ? 3 : needsModel ? 4 : 5;
          setStep(target);
          setMaxStep(target);
        })
        .catch(() => toast.error("Could not resume that draft."));
    }
  }, [settings, health, params, templatesLoading]);

  useEffect(() => {
    if (health && !demoTouched.current && booted.current && !idRef.current) upd({ demo: !health.allKeys });
  }, [health, upd]);

  useEffect(() => {
    if (bundle) setScriptDraft(bundle.project.scriptText);
  }, [bundle]);

  const go = (n: number) => {
    setErr(null);
    setStep(n);
    setMaxStep((m) => Math.max(m, n));
    window.scrollTo({ top: 0 });
  };

  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setErr(null);
    try {
      return await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(msg);
      toast.error(msg);
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  const refsList = useMemo(() => f.references.split("\n").map((s) => s.trim()).filter(Boolean), [f.references]);

  const buildOptions = () => ({
    captionStyle: f.captionStyle,
    captionLook: f.captionLook,
    hookTitle: f.hookTitle,
    music: { enabled: f.music, assetId: null as string | null },
    voiceId: f.voiceId,
    voiceLabel: f.voiceLabel,
    languageConfirmed: f.languageConfirmed,
    voiceConfirmed: f.voiceConfirmed,
    imageModel: f.imageModelConfirmed ? f.imageModel : "",
  });

  async function ensureProject(): Promise<string> {
    if (idRef.current) return idRef.current;
    if (!f.mode) throw new Error("Choose an input mode first.");
    const created = await api<Bundle>("/api/projects", {
      method: "POST",
      json: {
        mode: f.mode,
        language: f.language,
        style: f.style,
        format: f.format,
        targetSeconds: f.targetSeconds,
        demo: f.demo,
        keepScript: f.mode === "script" ? f.keepScript : false,
        scriptText: f.mode === "script" ? f.script : undefined,
        source:
          f.mode === "topic"
            ? { topic: f.topic, angle: f.angle || undefined, audience: f.audience || undefined, thesis: f.thesis || undefined, references: refsList, research: f.research }
            : undefined,
        options: buildOptions(),
      },
    });
    idRef.current = created.project.id;
    setBundle(created);
    router.replace(`/new?project=${created.project.id}`, { scroll: false });
    return created.project.id;
  }

  const post = async <T = Bundle,>(id: string, json: unknown) => api<T>(`/api/projects/${id}/actions`, { method: "POST", json });
  const patch = async (id: string, json: unknown) => {
    const b = await api<Bundle>(`/api/projects/${id}`, { method: "PATCH", json });
    setBundle(b);
    return b;
  };

  /* ------------------------------ step handlers ------------------------------ */

  async function uploadFile(kind: "document" | "audio", file: File) {
    await run(`upload-${kind}`, async () => {
      const id = await ensureProject();
      const form = new FormData();
      form.set("kind", kind);
      form.set("file", file);
      const b = await api<Bundle & { extracted?: { words: number; warnings: string[] }; audio?: { durationMs: number } }>(`/api/projects/${id}/import`, { method: "POST", form });
      setBundle(b);
      if (kind === "audio") upd({ targetSeconds: Math.round((b.audio?.durationMs ?? 0) / 1000) || f.targetSeconds });
      toast.success(kind === "document" ? `Extracted ${b.extracted?.words ?? 0} words` : "Audio uploaded");
    });
  }

  async function fetchUrl() {
    await run("fetch-url", async () => {
      const id = await ensureProject();
      try {
        const b = await api<Bundle>(`/api/projects/${id}/import`, { method: "POST", json: { kind: "url", url: f.url } });
        setBundle(b);
        toast.success("Article extracted");
      } catch (e) {
        if (e instanceof ApiFailure && e.code === "url_failed") {
          setErr(e.message);
          return;
        }
        throw e;
      }
    });
  }

  async function usePastedText() {
    await run("manual-text", async () => {
      const id = await ensureProject();
      const text = normalizeScript(f.manualText);
      await patch(id, { source: { url: f.url || undefined, extractedText: text, extractedWordCount: countWords(text), warnings: ["Text was pasted manually."] } });
      toast.success("Using your pasted text as the source");
    });
  }

  async function transcribe() {
    await run("transcribe", async () => {
      const id = await ensureProject();
      const b = await post<Bundle & { transcription?: { words: number } }>(id, { action: "transcribe" });
      setBundle(b);
      upd({ transcript: b.project.scriptText });
      toast.success("Transcript ready. Read it and correct anything before continuing.");
    });
  }

  async function continueFromSource() {
    await run("save-source", async () => {
      if (f.mode === "script") {
        const text = normalizeScript(f.script);
        if (idRef.current) {
          const p = bundle!.project;
          if (normalizeScript(p.scriptText) !== text) {
            await patch(idRef.current, { keepScript: false, scriptText: text, scriptLabel: "Edited in wizard" });
          }
          await patch(idRef.current, { keepScript: f.keepScript });
        } else await ensureProject();
      } else if (f.mode === "topic") {
        const id = await ensureProject();
        await patch(id, { source: { topic: f.topic, angle: f.angle || undefined, audience: f.audience || undefined, thesis: f.thesis || undefined, references: refsList, research: f.research } });
      } else if (f.mode === "audio") {
        const id = await ensureProject();
        const b = await post(id, { action: "use_transcript", text: f.transcript });
        setBundle(b);
      } else {
        await ensureProject();
      }
      go(3);
    });
  }

  async function continueFromSettings() {
    await run("save-settings", async () => {
      const id = await ensureProject();
      await patch(id, {
        language: f.language,
        style: f.style,
        format: f.format,
        targetSeconds: f.mode === "audio" ? undefined : f.targetSeconds,
        demo: f.demo,
        options: buildOptions(),
      });
      go(4);
    });
  }

  async function continueFromImages() {
    await run("save-images", async () => {
      const id = await ensureProject();
      await patch(id, { options: { imageModel: f.demo || !f.imageModelConfirmed ? "" : f.imageModel } });
      go(5);
    });
  }

  async function draftNow() {
    await run("draft", async () => {
      const id = await ensureProject();
      const b = await post<Bundle & { draft?: { aiAssisted: boolean } }>(id, { action: "draft_script" });
      setBundle(b);
      toast.success(b.draft?.aiAssisted ? "The writing model drafted the narration. Review it below." : "Extractive draft ready. It uses leading sentences of your source; edit freely.");
    });
  }

  async function saveScriptEdits() {
    const id = idRef.current;
    if (!id) return;
    await run("save-script", async () => {
      await patch(id, { keepScript: false, scriptText: scriptDraft, scriptLabel: "Edited in wizard" });
      if (f.keepScript && f.mode === "script") await patch(id, { keepScript: true });
    });
  }

  async function setLock(on: boolean) {
    const id = idRef.current;
    if (!id) return;
    upd({ keepScript: on });
    await run("lock", async () => {
      if (on && scriptDraft !== bundle?.project.scriptText) await patch(id, { keepScript: false, scriptText: scriptDraft });
      await patch(id, { keepScript: on });
    });
  }

  async function approve() {
    const id = idRef.current;
    if (!id || !bundle) return;
    await run("approve", async () => {
      if (normalizeScript(scriptDraft) !== normalizeScript(bundle.project.scriptText)) {
        await patch(id, { keepScript: false, scriptText: scriptDraft, scriptLabel: "Edited in wizard" });
        if (f.keepScript && f.mode === "script") await patch(id, { keepScript: true });
      }
      await post(id, { action: "request_script_approval" });
      const b = await post<Bundle & { storyboard?: { warnings: string[] } }>(id, { action: "approve_script" });
      setBundle(b);
      for (const w of b.storyboard?.warnings ?? []) toast.warning(w);
      go(6);
    });
  }

  async function toggleClaim(claimId: string, approved: boolean) {
    const id = idRef.current;
    const claims = bundle?.project.source.claims;
    if (!id || !claims) return;
    const next = claims.map((c) => (c.id === claimId ? { ...c, approved } : c));
    setBundle(await post(id, { action: "set_claims", claims: next }));
  }

  /* --------------------------------- renders --------------------------------- */

  const p = bundle?.project;
  const scriptWords = countWords(scriptDraft);
  const speakMs = estimateSpeakingMs(scriptDraft, wpm);
  const diffPct = f.targetSeconds ? Math.round(((speakMs / 1000 - f.targetSeconds) / f.targetSeconds) * 100) : 0;
  const locked = Boolean(p?.keepScript) && f.mode === "script";
  const needsDraft = f.mode === "topic" || f.mode === "document" || f.mode === "url";
  const claims = p?.source.claims ?? [];
  const unreviewed = claims.filter((c) => !c.verified && !c.approved).length;
  const tags = useMemo(() => findTags(normalizeScript(scriptDraft)), [scriptDraft]);

  const canContinueSource =
    (f.mode === "script" && countWords(f.script) >= 8) ||
    (f.mode === "topic" && f.topic.trim().length >= 3) ||
    (f.mode === "document" && Boolean(p?.source.extractedText && (p.source.extractedWordCount ?? 0) > 20)) ||
    (f.mode === "url" && Boolean(p?.source.extractedText && (p.source.extractedWordCount ?? 0) > 20)) ||
    (f.mode === "audio" && Boolean(p?.source.audioAssetId) && countWords(f.transcript) >= 3);

  const keyMissing = health && !f.demo && f.mode === "topic" && !scriptKeyOk;
  const missingLiveKeys = health ? [scriptKeyOk ? null : scriptMissingLabel, health.keys.fal ? null : "FAL_KEY", health.keys.elevenlabs ? null : "ELEVENLABS_API_KEY"].filter((k): k is string => Boolean(k)) : [];
  const missing = [!f.languageConfirmed && "confirm the language", f.mode !== "audio" && !f.voiceConfirmed && "choose and confirm a voice"].filter(Boolean) as string[];

  return (
    <div className="mx-auto w-full max-w-[1100px] px-6 py-8 lg:px-10 lg:py-10">
      <PageHeader
        eyebrow={`New video · step ${step} of ${STEPS.length}`}
        title={["What are you starting from?", "Add your source", "Choose the look and sound", "Choose the illustration model", "Review the narration", "Your storyboard is ready"][step - 1]}
        description={
          [
            "Five ways in. Your material always belongs to you: nothing is rewritten unless you ask.",
            "Everything here stays on this Mac until you generate.",
            "Language, length, format, voice, style and captions. You can change most of it later in the editor.",
            "Every scene gets one generated illustration, and each model looks and costs differently. You choose; you can switch later in the editor.",
            "This is the text that will be spoken. Approve it to build the storyboard (free; nothing is generated yet).",
            "Scenes and visual directions are drafted. No images or audio have been generated, so nothing has been spent.",
          ][step - 1]
        }
      />
      <div className="mt-6">
        <Stepper step={step} max={maxStep} onGo={go} />
      </div>

      {err ? <ErrorNote className="mt-6">{err}</ErrorNote> : null}

      <div className="mt-8">
        {/* ------------------------------ 1. Mode ------------------------------ */}
        {step === 1 ? (
          <div className="space-y-6">
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {MODES.map((m) => {
                const Icon = m.icon;
                const on = f.mode === m.id;
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => {
                        upd({ mode: m.id, keepScript: m.id === "script" });
                        go(2);
                      }}
                      aria-pressed={on}
                      className={cn("flex h-full w-full flex-col items-start gap-3 rounded-2xl border bg-panel p-5 text-left transition-colors hover:border-primary/60", on ? "border-primary" : "border-border")}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="grid size-10 place-items-center rounded-xl border border-border bg-background text-primary"><Icon className="size-5" strokeWidth={1.6} /></span>
                        {m.badge ? <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10.5px] font-medium text-lilac">{m.badge}</span> : null}
                      </div>
                      <h2 className="text-[17px] font-semibold tracking-tight">{m.title}</h2>
                      <p className="text-[13px] leading-relaxed text-muted-foreground">{m.blurb}</p>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="rounded-2xl border border-dashed border-border bg-panel/50 p-5 text-[13px] text-muted-foreground">
              <span className="font-medium text-foreground">Making many at once?</span> Upload a CSV and see the cost of the whole batch before anything starts.{" "}
              <Link href="/new/batch" className="text-lilac underline-offset-4 hover:underline">Batch from CSV</Link>
            </div>
            <Note>No API keys yet? Turn on <b className="text-foreground">DEMO mode</b> in step 3. It uses a local system voice and procedural placeholder art, makes no paid calls, and still renders a real MP4.</Note>
          </div>
        ) : null}

        {/* ------------------------------ 2. Source ------------------------------ */}
        {step === 2 && f.mode ? (
          <div className="space-y-6">
            {f.mode === "script" ? (
              <>
                <Field label="Narration script" htmlFor="script" hint="Paragraphs, speaker cues and expressive tags like [whispers] are fine. Tags are treated as metadata and never read aloud.">
                  <Textarea id="script" value={f.script} onChange={(e) => upd({ script: e.target.value })} rows={14} placeholder="Paste or write the full script here…" className="min-h-[300px] resize-y text-[14px] leading-relaxed" />
                </Field>
                <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-muted-foreground">
                  <span className="tabular-nums">{countWords(f.script)} words</span>
                  <span>·</span>
                  <span className="tabular-nums">≈ {formatDuration(estimateSpeakingMs(f.script, wpm))} spoken</span>
                  {SAMPLE_SCRIPTS.map((s) => (
                    <Button key={s.id} variant="outline" size="sm" className="ml-auto first:ml-auto" onClick={() => upd({ script: s.script, language: s.language, style: s.style, languageConfirmed: false, voiceId: "", voiceLabel: "", voiceConfirmed: false })}>
                      <Sparkles data-icon="inline-start" /> {s.language === "tr" ? "Türkçe örnek betik" : "Insert English sample"}
                    </Button>
                  ))}
                </div>
                <div className="flex items-start gap-3 rounded-2xl border border-border bg-panel p-4">
                  <Switch checked={f.keepScript} onCheckedChange={(v) => upd({ keepScript: v })} aria-label="Keep Original Script" className="mt-0.5" />
                  <div>
                    <div className="flex items-center gap-2 text-[14px] font-medium">{f.keepScript ? <Lock className="size-3.5 text-primary" /> : <LockOpen className="size-3.5 text-warning" />} Keep Original Script</div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                      {f.keepScript ? "On. No paraphrasing, shortening or rewriting of the spoken text. Kumquat only splits it into scenes and writes visual directions." : "Off. You can edit the narration directly in the next steps. Polish and fit tools still show a diff before anything changes."}
                    </p>
                  </div>
                </div>
              </>
            ) : null}

            {f.mode === "topic" ? (
              <div className="grid gap-5 lg:grid-cols-2">
                <Field label="Topic" htmlFor="topic" className="lg:col-span-2"><Input id="topic" value={f.topic} onChange={(e) => upd({ topic: e.target.value })} placeholder="e.g. How the first printing press in Istanbul changed what people could read" className="h-10" /></Field>
                <Field label="Angle (optional)" htmlFor="angle" hint="The point of view or question that makes this specific."><Input id="angle" value={f.angle} onChange={(e) => upd({ angle: e.target.value })} className="h-9" /></Field>
                <Field label="Audience (optional)" htmlFor="aud"><Input id="aud" value={f.audience} onChange={(e) => upd({ audience: e.target.value })} className="h-9" placeholder="curious general readers" /></Field>
                <Field label="Desired thesis (optional)" htmlFor="thesis" hint="Treated as a claim to test, not a fact to assume." className="lg:col-span-2"><Input id="thesis" value={f.thesis} onChange={(e) => upd({ thesis: e.target.value })} className="h-9" /></Field>
                <Field label="References (optional, one URL or title per line)" htmlFor="refs" className="lg:col-span-2"><Textarea id="refs" value={f.references} onChange={(e) => upd({ references: e.target.value })} rows={3} className="text-[13px]" /></Field>
                <div className="flex items-start gap-3 rounded-2xl border border-border bg-panel p-4 lg:col-span-2">
                  <Switch checked={f.research} onCheckedChange={(v) => upd({ research: v })} aria-label="Research with web search" className="mt-0.5" />
                  <div>
                    <div className="text-[14px] font-medium">Research with web search</div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">The writing model searches the web and the script cites only sources it actually found. Claims it cannot verify are flagged for you to approve or edit. Kumquat never invents citations.</p>
                  </div>
                </div>
                {keyMissing ? <Note tone="warn" >Topic to Video writes with {scriptProviderName} and needs {health?.writing && !health.writing.keyRequired ? <span>it to be configured (base URL and model) in <Link href="/settings" className="underline underline-offset-4">Settings → Models</Link></span> : <span><span className="font-mono">{scriptKey}</span> in .env</span>}. Without it, use Script to Video and paste your own script.</Note> : null}
                {f.demo ? <Note tone="warn">DEMO mode has no writing model, so topics cannot be drafted. Turn DEMO off in step 3 after adding a key, or choose Script to Video.</Note> : null}
              </div>
            ) : null}

            {f.mode === "document" ? (
              <>
                {!p?.source.extractedText ? (
                  <Dropzone accept=".md,.markdown,.txt,.pdf,.docx" busy={busy === "upload-document"} onFile={(file) => uploadFile("document", file)} title="Choose a document or drop it here" hint=".md, .txt, .pdf or .docx up to 20 MB. Text is extracted locally. Scanned (image-only) PDFs need OCR, which is not supported yet." />
                ) : (
                  <div className="panel space-y-3 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[14px] font-medium">{p.source.documentName}</div>
                      <span className="text-[12px] text-muted-foreground">{p.source.extractedWordCount} words extracted</span>
                    </div>
                    {p.source.warnings?.map((w) => <Note key={w} tone="warn">{w}</Note>)}
                    <div className="eyebrow">Source text (not narrated)</div>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-4 font-sans text-[12.5px] leading-relaxed text-muted-foreground">{p.source.extractedText.slice(0, 4000)}{p.source.extractedText.length > 4000 ? "\n…" : ""}</pre>
                    <Dropzone accept=".md,.markdown,.txt,.pdf,.docx" busy={busy === "upload-document"} onFile={(file) => uploadFile("document", file)} title="Replace the document" hint="Uploading another file replaces the extracted text." />
                  </div>
                )}
              </>
            ) : null}

            {f.mode === "url" ? (
              <div className="space-y-4">
                <Field label="URL" htmlFor="url" hint="Public pages, YouTube, Instagram Reels and TikTok links. Kumquat respects robots.txt and never tries to bypass paywalls or logins.">
                  <div className="flex gap-2">
                    <Input id="url" value={f.url} onChange={(e) => upd({ url: e.target.value })} placeholder="https://…" className="h-10" onKeyDown={(e) => e.key === "Enter" && f.url.trim() && fetchUrl()} />
                    <Button onClick={fetchUrl} disabled={!f.url.trim() || busy === "fetch-url"} className="h-10">{busy === "fetch-url" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null} Fetch content</Button>
                  </div>
                </Field>
                {p?.source.extractedText && p.source.url ? (
                  <div className="panel space-y-3 p-5">
                    <div className="text-[14px] font-medium">{p.source.urlTitle || "Untitled article"}</div>
                    <a href={p.source.url} target="_blank" rel="noreferrer noopener" className="block truncate text-[12px] text-lilac underline-offset-4 hover:underline">{p.source.url}</a>
                    {p.source.warnings?.map((w) => <Note key={w} tone="warn">{w}</Note>)}
                    {p.source.urlSummary ? <p className="text-[13px] leading-relaxed text-muted-foreground"><span className="text-foreground/80">Summary: </span>{p.source.urlSummary}</p> : null}
                    <div className="text-[12px] text-muted-foreground">{p.source.extractedWordCount} words extracted</div>
                  </div>
                ) : null}
                {err && !p?.source.extractedText ? (
                  <div className="space-y-2">
                    <Field label="Paste the article text instead" htmlFor="manual" hint="Use this when the page needs a login, a subscription or JavaScript.">
                      <Textarea id="manual" value={f.manualText} onChange={(e) => upd({ manualText: e.target.value })} rows={8} className="text-[13px]" />
                    </Field>
                    <Button variant="outline" onClick={usePastedText} disabled={countWords(f.manualText) < 30 || busy === "manual-text"}>Use pasted text</Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {f.mode === "audio" ? (
              <div className="space-y-5">
                <Note>Your recording is authoritative: Kumquat does <b className="text-foreground">not</b> call ElevenLabs for narration, and the video is exactly as long as your audio.</Note>
                {!p?.source.audioAssetId ? (
                  <Dropzone accept=".mp3,.wav,audio/mpeg,audio/wav" busy={busy === "upload-audio"} onFile={(file) => uploadFile("audio", file)} title="Choose an .mp3 or .wav, or drop it here" hint="Up to 5 minutes. The file stays on this Mac." icon={<AudioLines className="size-7" strokeWidth={1.5} />} />
                ) : (
                  <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <div className="text-[14px] font-medium">{p.source.audioFileName}</div>
                      <div className="text-[12px] text-muted-foreground">{p.finalDurationMs ? `${formatDuration(p.finalDurationMs)} · ` : ""}video length will follow this audio</div>
                    </div>
                    <Dropzone accept=".mp3,.wav" busy={busy === "upload-audio"} onFile={(file) => uploadFile("audio", file)} title="Replace file" hint="" />
                  </div>
                )}
                <Field label="Transcript" htmlFor="transcript" hint="Paste the words spoken in the recording, or transcribe it. Captions are timed from this text, so correct any mistakes.">
                  <Textarea id="transcript" value={f.transcript} onChange={(e) => upd({ transcript: e.target.value })} rows={10} className="text-[14px] leading-relaxed" placeholder="Transcript of the recording…" />
                </Field>
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="outline" onClick={transcribe} disabled={!p?.source.audioAssetId || !health?.keys.elevenlabs || busy === "transcribe"}>
                    {busy === "transcribe" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Wand2 data-icon="inline-start" />} Transcribe with ElevenLabs Scribe
                  </Button>
                  {!health?.keys.elevenlabs ? <span className="text-[12px] text-muted-foreground">Needs <span className="font-mono">ELEVENLABS_API_KEY</span>. Without it, paste a transcript. Caption timing will then be approximate and adjustable.</span> : <span className="text-[12px] text-muted-foreground">Billed per minute of audio (see Settings for your price estimate).</span>}
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between pt-2">
              <Button variant="ghost" onClick={() => go(1)}><ArrowLeft data-icon="inline-start" /> Back</Button>
              <Button onClick={continueFromSource} disabled={!canContinueSource || busy === "save-source"}>
                {busy === "save-source" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null} Continue <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </div>
        ) : null}

        {/* ------------------------------ 3. Settings ------------------------------ */}
        {step === 3 ? (
          <div className="space-y-8">
            <section aria-labelledby="lang-h" className="panel space-y-3 p-5">
              <h2 id="lang-h" className="text-[14px] font-semibold">Content language <span className="font-normal text-warning">· required</span></h2>
              <LanguageConfirm
                value={f.language}
                confirmed={f.languageConfirmed}
                sampleText={f.mode === "script" ? f.script : f.mode === "audio" ? f.transcript : f.mode === "topic" ? f.topic : (bundle?.project.source.extractedText ?? "").slice(0, 2000)}
                onConfirm={(l) => upd(l === f.language && f.languageConfirmed ? {} : { language: l, languageConfirmed: true, voiceId: "", voiceLabel: "", voiceConfirmed: false })}
              />
            </section>

            <div className="grid gap-6 md:grid-cols-2">
              <Field label="Format">
                <Segmented label="Format" value={f.format} onChange={(v) => upd({ format: v })} options={[{ value: "9:16", label: "9:16 vertical" }, { value: "16:9", label: "16:9 wide" }]} />
              </Field>
              <Field label="Target length" hint={f.mode === "audio" ? "Follows the length of your audio." : "Used for pacing, scene count and cost estimates."}>
                <div className="flex flex-wrap items-center gap-2">
                  {[30, 45, 60, 90].map((sec) => (
                    <button key={sec} type="button" disabled={f.mode === "audio"} onClick={() => upd({ targetSeconds: sec })} aria-pressed={f.targetSeconds === sec} className={cn("rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors disabled:opacity-50", f.targetSeconds === sec ? "border-primary bg-primary/15 text-lilac" : "border-input text-muted-foreground hover:text-foreground")}>{sec}s</button>
                  ))}
                  <div className="flex items-center gap-1.5"><Input aria-label="Custom length in seconds" type="number" min={10} max={300} disabled={f.mode === "audio"} value={f.targetSeconds} onChange={(e) => upd({ targetSeconds: Number(e.target.value) })} className="h-8 w-20" /><span className="text-[12px] text-muted-foreground">sec</span></div>
                </div>
              </Field>
            </div>

            {f.mode !== "audio" ? (
              <section aria-labelledby="voice-h" className="panel space-y-3 p-5">
                <h2 id="voice-h" className="text-[14px] font-semibold">Narration voice <span className="font-normal text-warning">· listen, choose and confirm</span></h2>
                {!f.languageConfirmed ? <p className="text-[12.5px] text-muted-foreground">Confirm the language first. Voices are listed for it.</p> : (
                  <VoicePicker
                    language={f.language}
                    demo={f.demo}
                    voiceId={f.voiceId}
                    confirmed={f.voiceConfirmed}
                    onSelect={(id, label) => upd({ voiceId: id, voiceLabel: label, voiceConfirmed: false })}
                    onConfirm={(c) => upd({ voiceConfirmed: c })}
                  />
                )}
              </section>
            ) : (
              <Note>Audio to Video uses your recording as the narration, so there is no voice to choose.</Note>
            )}

            <Field label="Visual style" hint={getPreset(f.style).tagline}>
              <StylePicker value={f.style} onChange={(s) => upd({ style: s })} />
            </Field>

            <div className="grid gap-6 md:grid-cols-2">
              <Field label="Captions" htmlFor="cap">
                <NativeSelect id="cap" value={f.captionStyle} onChange={(e) => upd({ captionStyle: e.target.value as CaptionStyle })}>
                  {CAPTION_STYLES.map((c) => <option key={c} value={c}>{CAPTION_LABEL[c]}</option>)}
                </NativeSelect>
              </Field>
              <div className="space-y-3 pt-6">
                <label className="flex items-center gap-3 text-[13px]"><Switch checked={f.hookTitle} onCheckedChange={(v) => upd({ hookTitle: v })} aria-label="Title card" /> Show the title over the first scene</label>
                <label className="flex items-center gap-3 text-[13px]"><Switch checked={f.music} onCheckedChange={(v) => upd({ music: v })} aria-label="Background music" /> Background music, ducked under the voice<span className="text-[11.5px] text-muted-foreground">{f.demo ? "(a quiet synthetic bed in DEMO)" : "(upload a track you have the rights to in the editor)"}</span></label>
              </div>
            </div>

            {f.captionStyle !== "off" ? (
              <section aria-labelledby="cap-look-h" className="panel space-y-4 p-5">
                <div>
                  <h2 id="cap-look-h" className="text-[14px] font-semibold">Caption look</h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">Starts from the visual style. Change the font, letter case, colours, background and size; anything you leave alone follows the style.</p>
                </div>
                <CaptionDesigner look={f.captionLook} onChange={(look) => upd({ captionLook: look })} styleId={f.style} captionStyle={f.captionStyle} language={f.language} format={f.format} />
              </section>
            ) : null}

            <div className={cn("rounded-2xl border p-5", f.demo ? "border-warning/40 bg-warning/5" : "border-border bg-panel")}>
              <div className="flex items-start gap-3">
                <Switch checked={f.demo} onCheckedChange={(v) => { demoTouched.current = true; upd({ demo: v, voiceId: "", voiceLabel: "", voiceConfirmed: false }); }} aria-label="DEMO mode" className="mt-0.5" />
                <div>
                  <div className="text-[14px] font-medium">DEMO mode {f.demo ? <span className="ml-2 rounded-md border border-warning/40 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-warning">on</span> : null}</div>
                  <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-muted-foreground">
                    {f.demo
                      ? "Narration comes from a local system voice and the art is generated on this Mac. No paid API calls are made, the video is clearly marked as demo art, and the result is a real MP4."
                      : health && missingLiveKeys.length > 0
                        ? `Live providers need keys in .env. Missing: ${missingLiveKeys.join(", ")}. You will see an estimate and set a maximum spend before anything is billed.`
                        : `Live providers (${scriptProviderName}, fal.ai, ElevenLabs). You will see an estimate and set a maximum spend before anything is billed.`}
                  </p>
                </div>
              </div>
            </div>

            {missing.length ? <p className="text-right text-[12px] text-warning">To continue: {missing.join(" and ")}.</p> : null}
            <div className="flex items-center justify-between">
              <Button variant="ghost" onClick={() => go(2)}><ArrowLeft data-icon="inline-start" /> Back</Button>
              <Button onClick={continueFromSettings} disabled={busy === "save-settings" || missing.length > 0} title={missing.length ? `First ${missing.join(" and ")}` : undefined}>
                {busy === "save-settings" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null} Continue <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </div>
        ) : null}

        {/* ------------------------------ 4. Illustrations ------------------------------ */}
        {step === 4 ? (
          <div className="space-y-6">
            {f.demo ? (
              <div className="panel space-y-2 p-5">
                <h2 className="text-[14px] font-semibold">DEMO art <span className="font-normal text-success">· free</span></h2>
                <p className="max-w-2xl text-[13px] leading-relaxed text-muted-foreground">DEMO mode draws procedural placeholder art on this Mac, so there is no image model to choose and nothing is billed. To pick a real model, go back and turn DEMO mode off in step 3.</p>
              </div>
            ) : (
              <section aria-labelledby="img-h" className="space-y-3">
                <h2 id="img-h" className="text-[14px] font-semibold">Illustration model <span className="font-normal text-warning">· required</span></h2>
                <p className="max-w-2xl text-[12.5px] text-muted-foreground">Prices are per image at the size Kumquat requests. Roughly {approxSceneCount(f.targetSeconds)} scenes are expected for {f.targetSeconds} seconds; the real count is known after the storyboard.</p>
                <ImageModelPicker
                  value={f.imageModel}
                  confirmed={f.imageModelConfirmed}
                  suggestedId={settings?.models.image ?? ""}
                  scenes={approxSceneCount(f.targetSeconds)}
                  fallbackUsd={settings?.prices.imageUsd ?? 0.05}
                  onChoose={(id) => upd({ imageModel: id, imageModelConfirmed: true })}
                />
              </section>
            )}
            {!f.demo && !f.imageModelConfirmed ? <p className="text-right text-[12px] text-warning">To continue: choose an illustration model.</p> : null}
            <div className="flex items-center justify-between">
              <Button variant="ghost" onClick={() => go(3)}><ArrowLeft data-icon="inline-start" /> Back</Button>
              <Button onClick={continueFromImages} disabled={busy === "save-images" || (!f.demo && !f.imageModelConfirmed)} title={!f.demo && !f.imageModelConfirmed ? "First choose an illustration model" : undefined}>
                {busy === "save-images" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null} Continue <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </div>
        ) : null}

        {/* ------------------------------ 5. Script ------------------------------ */}
        {step === 5 && p ? (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-5">
              {needsDraft && !p.scriptText ? (
                <div className="panel flex flex-col items-start gap-3 p-6">
                  <h2 className="text-[16px] font-semibold">Draft the narration</h2>
                  <p className="max-w-xl text-[13px] leading-relaxed text-muted-foreground">
                    {f.mode === "topic"
                      ? `${scriptProviderName} will write about “` + f.topic + "” in " + (f.language === "tr" ? "Turkish" : "English") + (f.research ? ", researching the web first." : ".") + " You approve the text before any narration is generated."
                      : p.demo || !scriptKeyOk
                        ? `No ${scriptProviderName} key or model is available, so Kumquat will make an extractive draft: the leading sentences of your source, trimmed to about the target length. It is plain and predictable; edit it freely.`
                        : `${scriptProviderName} (${scriptModel?.label ?? scriptModel?.model ?? "selected model"}) will turn the source into a spoken script of about the target length. The source stays separate from the narration, and you approve the result.`}
                  </p>
                  <Button onClick={draftNow} disabled={busy === "draft"}>{busy === "draft" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Wand2 data-icon="inline-start" />} {busy === "draft" ? "Drafting…" : "Draft narration"}</Button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    {f.mode === "script" ? (
                      <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium", locked ? "border-primary/40 bg-primary/10 text-lilac" : "border-warning/40 bg-warning/10 text-warning")}>
                        {locked ? <Lock className="size-3" /> : <LockOpen className="size-3" />} {locked ? "Script locked: spoken text is verbatim" : "Script unlocked"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-[12px] text-muted-foreground">{p.source.draftOrigin === "claude" ? "Draft by Claude" : p.source.draftOrigin === "openrouter" ? "Draft by OpenRouter" : p.source.draftOrigin === "local" ? "Draft by local model" : p.source.draftOrigin === "custom" ? `Draft by ${scriptProviderName}` : p.source.draftOrigin === "extractive" ? "Extractive draft (no AI)" : p.source.draftOrigin === "transcript" ? "From your transcript" : "Narration"}</span>
                    )}
                    {f.mode === "script" ? (
                      locked ? <Button variant="outline" size="sm" onClick={() => setLock(false)}><LockOpen data-icon="inline-start" /> Unlock to edit</Button> : <Button variant="outline" size="sm" onClick={() => setLock(true)}><Lock data-icon="inline-start" /> Lock again</Button>
                    ) : null}
                    {scriptDraft !== p.scriptText && !locked ? <Button size="sm" variant="secondary" onClick={saveScriptEdits} disabled={busy === "save-script"}>Save edits</Button> : null}
                  </div>

                  <Textarea value={scriptDraft} onChange={(e) => setScriptDraft(e.target.value)} readOnly={locked} aria-label="Narration script" rows={16} className={cn("min-h-[340px] resize-y text-[14.5px] leading-relaxed", locked && "cursor-default bg-muted/40")} />

                  <div className="grid gap-3 sm:grid-cols-3">
                    <Stat label="Words" value={scriptWords} />
                    <Stat label="Estimated speaking time" value={formatDuration(speakMs)} tone={Math.abs(diffPct) > 15 ? "warn" : "ok"} />
                    <Stat label="Target" value={`${f.targetSeconds}s ${diffPct === 0 ? "" : diffPct > 0 ? `(+${diffPct}%)` : `(${diffPct}%)`}`} tone={Math.abs(diffPct) > 15 ? "warn" : undefined} />
                  </div>

                  {bundle?.tagWarnings.length ? (
                    <Note tone="warn"><div className="font-medium">Unsupported audio tags</div><ul className="mt-1 list-disc pl-4">{bundle.tagWarnings.slice(0, 5).map((w) => <li key={`${w.line}-${w.tag}`}>line {w.line}: {w.message}</li>)}</ul></Note>
                  ) : null}
                  {tags.length ? (
                    <div className="text-[12px] text-muted-foreground">
                      Control markers found ({tags.length}): {tags.slice(0, 8).map((t) => <code key={`${t.start}`} className="mr-1.5 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px]">{t.raw}</code>)}
                      <span className="block pt-1">These are not spoken. They are kept as metadata and listed in the manifest.</span>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
                    <Button variant="outline" size="sm" onClick={() => setRewrite("polish")} disabled={Boolean(busy)}><Wand2 data-icon="inline-start" /> Polish copy</Button>
                    <Button variant="outline" size="sm" onClick={() => setRewrite("fit")} disabled={Boolean(busy)}>Fit to duration</Button>
                    <Button variant="outline" size="sm" disabled={Boolean(busy) || normalizeScript(p.scriptOriginal) === normalizeScript(p.scriptText)} onClick={async () => setBundle(await post(p.id, { action: "preserve_verbatim" }))} title="Restore the original and lock it">Preserve verbatim</Button>
                    {bundle?.versions.length ? (
                      <span className="ml-auto inline-flex items-center gap-2 text-[12px] text-muted-foreground"><History className="size-3.5" />
                        <NativeSelect aria-label="Restore a previous version" className="h-8 w-56 text-[12px]" value="" onChange={async (e) => { if (e.target.value) setBundle(await post(p.id, { action: "restore_script", versionId: e.target.value })); }}>
                          <option value="">Version history ({bundle.versions.length})</option>
                          {bundle.versions.map((v) => <option key={v.id} value={v.id}>{v.label} · {v.words}w</option>)}
                        </NativeSelect>
                      </span>
                    ) : null}
                  </div>
                </>
              )}

              {f.mode === "topic" && claims.length ? (
                <section className="panel p-5" aria-labelledby="claims">
                  <h2 id="claims" className="text-[15px] font-semibold">Claims and sources</h2>
                  <p className="mt-1 text-[12.5px] text-muted-foreground">Every claim is checked against sources that were actually found. Unverified ones need your approval, or edit the narration to remove them.</p>
                  <ul className="mt-4 space-y-2.5">
                    {claims.map((c) => (
                      <li key={c.id} className={cn("flex items-start gap-3 rounded-xl border p-3 text-[13px]", c.verified ? "border-border" : "border-warning/40 bg-warning/5")}>
                        <div className="min-w-0 flex-1">
                          <div className="leading-snug">{c.text}</div>
                          <div className="mt-1 text-[11.5px] text-muted-foreground">
                            {c.verified && c.sourceUrl ? <a href={c.sourceUrl} target="_blank" rel="noreferrer noopener" className="text-lilac underline-offset-4 hover:underline">{c.sourceTitle || c.sourceUrl}</a> : <span className="text-warning">Could not be verified</span>}
                          </div>
                        </div>
                        {!c.verified ? <label className="flex shrink-0 items-center gap-2 text-[12px]"><Switch size="sm" checked={c.approved} onCheckedChange={(v) => toggleClaim(c.id, v)} aria-label={`Approve claim: ${c.text}`} /> Approve</label> : null}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <div className="flex items-center justify-between pt-2">
                <Button variant="ghost" onClick={() => go(4)}><ArrowLeft data-icon="inline-start" /> Back</Button>
                <Button onClick={approve} disabled={!scriptDraft.trim() || busy === "approve" || unreviewed > 0 || (needsDraft && !p.scriptText)} title={unreviewed ? `${unreviewed} claim(s) still need review` : undefined}>
                  {busy === "approve" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Check data-icon="inline-start" />} {busy === "approve" ? "Building storyboard…" : "Approve script & build storyboard"}
                </Button>
              </div>
              {busy === "approve" ? <p role="status" className="text-right text-[12px] text-lilac">{f.demo ? "Splitting the script into scenes…" : `${scriptProviderName} is directing the scenes. This usually takes 15 to 25 seconds. Please don’t click again.`}</p> : null}
              {unreviewed > 0 ? <p className="text-right text-[12px] text-warning">{unreviewed} unverified claim(s) must be approved or removed first.</p> : null}
            </div>

            <aside className="space-y-4" aria-label="Source">
              <div className="panel space-y-2 p-4 text-[12.5px]">
                <div className="eyebrow">Settings</div>
                <div className="flex justify-between"><span className="text-muted-foreground">Mode</span><span>{MODES.find((m) => m.id === f.mode)?.title}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Language</span><span>{f.language === "tr" ? "Türkçe" : "English"}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Style</span><span>{getPreset(f.style).name}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Format</span><span>{f.format}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Providers</span><span>{f.demo ? "DEMO (local)" : "Live"}</span></div>
                <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">Illustrations</span><span className="truncate font-mono text-[11.5px]">{f.demo ? "DEMO art" : f.imageModel || "—"}</span></div>
              </div>
              {(f.mode === "document" || f.mode === "url") && p.source.extractedText ? (
                <div className="panel p-4">
                  <div className="eyebrow">Source · not spoken</div>
                  <div className="mt-2 text-[12.5px] font-medium">{p.source.url ? p.source.urlTitle || p.source.url : p.source.documentName}</div>
                  {p.source.url ? <a href={p.source.url} target="_blank" rel="noreferrer noopener" className="block truncate text-[11.5px] text-lilac hover:underline">{p.source.url}</a> : null}
                  <details className="mt-3 text-[12px] text-muted-foreground"><summary className="cursor-pointer text-foreground/80">Extracted text ({p.source.extractedWordCount} words)</summary><p className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap leading-relaxed">{p.source.extractedText.slice(0, 6000)}</p></details>
                </div>
              ) : null}
              <Note>Nothing is sent to a voice or image provider until you approve generation in the editor, after seeing the estimated cost.</Note>
            </aside>
          </div>
        ) : null}

        {/* ------------------------------ 6. Storyboard ------------------------------ */}
        {step === 6 && bundle ? (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-4">
              <Stat label="Scenes" value={bundle.scenes.length} />
              <Stat label="Estimated length" value={formatDuration(bundle.scenes.reduce((a, s) => a + s.durationMs, 0))} />
              <Stat label="Providers" value={bundle.project.demo ? "DEMO · local" : "Live"} tone={bundle.project.demo ? "warn" : undefined} />
              <Stat label="Estimated cost" value={bundle.plan ? (bundle.project.demo ? "$0.00" : `≈ ${formatUsd(bundle.plan.estimate.totalUsd)}`) : "—"} />
            </div>

            {bundle.plan && !bundle.project.demo ? (
              <div className="panel p-5">
                <div className="flex items-baseline justify-between"><h2 className="text-[15px] font-semibold">Rough cost estimate</h2><span className="eyebrow">estimated · not billed</span></div>
                <ul className="mt-3 divide-y divide-border/70 text-[13px]">
                  {bundle.plan.estimate.lines.map((l) => <li key={l.id} className="flex items-center justify-between py-2"><span>{l.label} <span className="text-muted-foreground">· {l.units} {l.unit}</span></span><span className="tabular-nums">{formatUsd(l.totalUsd)}</span></li>)}
                </ul>
                <p className="mt-3 text-[12px] text-muted-foreground">{bundle.plan.estimate.note} You will set a maximum spend (ceiling {formatUsd(bundle.plan.ceilingCents / 100)}) before generating.</p>
              </div>
            ) : null}

            <ol className="grid gap-3 md:grid-cols-2" aria-label="Scenes">
              {bundle.scenes.map((s) => (
                <li key={s.id} className="panel flex gap-4 p-4">
                  <div className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-background font-mono text-[12px] text-muted-foreground">{s.idx + 1}</div>
                  <div className="min-w-0 space-y-1.5">
                    <p className="line-clamp-3 text-[13.5px] leading-snug">{s.text}</p>
                    <p className="line-clamp-2 text-[11.5px] italic leading-snug text-muted-foreground">{s.visualPrompt}</p>
                    <div className="font-mono text-[10.5px] text-muted-foreground">~{(s.durationMs / 1000).toFixed(1)}s · {s.motion} · {s.transition}</div>
                  </div>
                </li>
              ))}
            </ol>

            <div className="flex items-center justify-between">
              <Button variant="ghost" onClick={() => go(5)}><ArrowLeft data-icon="inline-start" /> Back to script</Button>
              <div className="flex items-center gap-2">
                <Link href="/projects" className="text-[13px] text-muted-foreground hover:text-foreground">Save for later</Link>
                <Button onClick={() => router.push(`/projects/${bundle.project.id}`)}>Open storyboard editor <ArrowRight data-icon="inline-end" /></Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {p ? <RewriteDialog projectId={p.id} mode={rewrite} targetSeconds={f.targetSeconds} onClose={() => setRewrite(null)} onAccepted={(b) => setBundle(b)} /> : null}
      <Bar value={step / STEPS.length} className="mt-10 h-px opacity-40" label="Wizard progress" />
    </div>
  );
}
