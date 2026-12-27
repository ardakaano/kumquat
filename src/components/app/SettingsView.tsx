"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, CircleAlert, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api, useApi } from "@/components/common/api";
import { ErrorNote, Field, NativeSelect, Note, PageHeader, Spinner } from "@/components/common/ui";
import { CAPTION_STYLES, FORMATS, LANGUAGES, type AppSettings } from "@/shared/types";
import { useStyles } from "@/components/common/styles";
import { ProviderLogo } from "@/components/common/ProviderLogo";
import { WritingModelField } from "@/components/app/WritingModelField";

interface Payload {
  settings: AppSettings;
  keys: { anthropic: boolean; openrouter: boolean; fal: boolean; elevenlabs: boolean; treg: boolean };
}

interface ModelRow { id: string; label: string; tier: string; unit: string; note: string; perImageUsd: number; live: boolean }

function ImageModelField({ draft, setDraft }: { draft: AppSettings; setDraft: (s: AppSettings) => void }) {
  const { data } = useApi<{ models: ModelRow[]; megapixels: number }>("/api/image-models");
  const models = data?.models ?? [];
  const [customMode, setCustomMode] = useState(false);
  const current = models.find((m) => m.id === draft.models.image);
  const custom = customMode || (!current && models.length > 0);
  const money = (n: number) => (n < 0.1 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);
  return (
    <div className="space-y-2 sm:col-span-2">
      <Field label="Default image model (fal.ai)" htmlFor="m-image" hint="Only a suggestion: every new video asks you to choose its model, and projects that never chose one use this. Prices come from fal's pricing API when a key is set.">
        <NativeSelect
          id="m-image"
          value={custom ? "__custom" : current ? current.id : "__custom"}
          onChange={(e) => {
            const m = models.find((x) => x.id === e.target.value);
            setCustomMode(!m);
            if (m) setDraft({ ...draft, models: { ...draft.models, image: m.id }, prices: { ...draft.prices, imageUsd: m.perImageUsd } });
          }}
        >
          {models.map((m) => <option key={m.id} value={m.id}>{m.label} · ≈ {money(m.perImageUsd)} per image{m.unit === "usage" ? " (assumed)" : ""}</option>)}
          <option value="__custom">Custom model ID…</option>
        </NativeSelect>
      </Field>
      {current && !custom ? <p className="text-[12px] leading-relaxed text-muted-foreground">{current.note} <span className="text-foreground/70">{current.live ? "Price checked live." : "Built-in price."}</span></p> : null}
      {custom || !models.length ? <Input aria-label="Custom image model ID" value={draft.models.image} onChange={(e) => setDraft({ ...draft, models: { ...draft.models, image: e.target.value } })} className="h-9 font-mono text-[12.5px]" placeholder="fal-ai/…" /> : null}
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="panel p-5 lg:p-6">
      <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
      {description ? <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-muted-foreground">{description}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Num({ id, value, onChange, step = 1, min, max, suffix }: { id: string; value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number; suffix?: string }) {
  return (
    <div className="relative">
      <Input id={id} type="number" inputMode="decimal" value={Number.isFinite(value) ? value : ""} step={step} min={min} max={max} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} className="h-9 pr-10" />
      {suffix ? <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">{suffix}</span> : null}
    </div>
  );
}

function KeyField({ name, set, usedFor, logo, onChanged }: { name: string; set: boolean; usedFor: string; logo: string; onChanged: () => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean | null; detail: string } | null>(null);
  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      setResult(await api<{ ok: boolean | null; detail: string }>("/api/settings/keys/test", { method: "POST", json: { name } }));
    } catch (e) {
      setResult({ ok: false, detail: e instanceof Error ? e.message : "Test failed" });
    } finally {
      setTesting(false);
    }
  };
  const save = async (next: string | null) => {
    setBusy(true);
    try {
      await api("/api/settings/keys", { method: "PUT", json: { [name]: next } });
      toast.success(next === null ? `${name} removed` : `${name} saved. It is active now, no restart needed.`);
      setValue("");
      setResult(null);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the key");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-border bg-background px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-background">
            <ProviderLogo name={logo} className={logo === "fal" ? "h-3.5" : "size-4.5"} />
          </span>
          <div className="min-w-0">
            <div className="font-mono text-[12.5px]">{name}</div>
            <div className="text-[11.5px] text-muted-foreground">{usedFor}</div>
          </div>
        </div>
        {set ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-success"><CheckCircle2 className="size-4" /> Set</span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-warning"><CircleAlert className="size-4" /> Not set</span>
        )}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) void save(value);
        }}
      >
        <Input
          type="password"
          name={`kumquat-${name}`}
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={set ? "Paste a new key to replace it" : "Paste your key here"}
          aria-label={`${name} value`}
          className="h-8 font-mono text-[12px]"
        />
        <Button type="submit" size="sm" disabled={busy || !value.trim()}>Save</Button>
        {set ? (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => window.confirm(`Remove ${name}? Live generation that needs it will stop working.`) && void save(null)}>Remove</Button>
        ) : null}
      </form>
      {set ? (
        <div className="mt-2.5 flex items-start gap-2">
          <Button type="button" size="xs" variant="outline" disabled={testing} onClick={test}>{testing ? "Testing…" : "Test (free)"}</Button>
          {result ? <p role="status" className={`text-[11.5px] leading-snug ${result.ok === true ? "text-success" : result.ok === false ? "text-destructive" : "text-warning"}`}>{result.detail}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

export function SettingsView() {
  const { data, error, loading, refresh } = useApi<Payload>("/api/settings");
  if (error) return <div className="p-8"><ErrorNote>Could not load settings: {error}</ErrorNote></div>;
  if (loading || !data) return <div className="flex items-center gap-2 p-10 text-sm text-muted-foreground"><Spinner /> Loading settings…</div>;
  return <SettingsForm data={data} refresh={refresh} />;
}

function SettingsForm({ data, refresh }: { data: Payload; refresh: () => Promise<void> }) {
  const { styles: styleList } = useStyles();
  const router = useRouter();
  const [draft, setDraft] = useState<AppSettings>(() => structuredClone(data.settings));
  const [baseline, setBaseline] = useState<AppSettings>(() => structuredClone(data.settings));
  const [saving, setSaving] = useState(false);
  const [newModel, setNewModel] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const saveRef = useRef<() => Promise<boolean>>(async () => false);

  const set = <K extends keyof AppSettings>(k: K, patch: Partial<AppSettings[K]>) => setDraft({ ...draft, [k]: { ...(draft[k] as object), ...(patch as object) } } as AppSettings);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const invalid = [draft.prices.imageUsd, draft.prices.voicePer1kCharsUsd, draft.prices.claudeInputPerMTokUsd, draft.prices.claudeOutputPerMTokUsd, draft.prices.openRouterInputPerMTokUsd, draft.prices.openRouterOutputPerMTokUsd, draft.limits.maxSpendPerVideoUsd, draft.output.crf, draft.speaking.wpmEn, draft.speaking.wpmTr].some((n) => !Number.isFinite(n));

  async function save(): Promise<boolean> {
    if (saving) return false;
    if (invalid) {
      setSaveError("Some values are invalid. Fix them before saving.");
      return false;
    }
    if (!dirty) return true;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await api<Payload>("/api/settings", { method: "PUT", json: draft });
      const saved = structuredClone(res.settings);
      setBaseline(saved);
      setDraft(structuredClone(saved));
      toast.success("Settings saved");
      await refresh();
      return true;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not save settings";
      setSaveError(message);
      toast.error(message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  // Keep the keyboard shortcut pointing at the latest save closure without reading a ref during render.
  useEffect(() => {
    saveRef.current = save;
  });

  function discard() {
    setDraft(structuredClone(baseline));
    setSaveError(null);
    toast.message("Changes discarded");
  }

  // Warn on reload / tab close while there are unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // Intercept in-app link clicks (sidebar, footer links, …) and ask what to do with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.hasAttribute("download")) return;
      if (anchor.target && anchor.target !== "_self") return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return; // same page or hash
      e.preventDefault();
      e.stopPropagation();
      setSaveError(null);
      setPendingHref(`${url.pathname}${url.search}${url.hash}`);
      setLeaveOpen(true);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty]);

  // ⌘S / Ctrl+S saves without scrolling back to the bar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && !saving && !invalid) void saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, saving, invalid]);

  function closeLeave() {
    setLeaveOpen(false);
    setPendingHref(null);
  }

  async function saveAndLeave() {
    const target = pendingHref;
    const ok = await save();
    if (!ok) return;
    setLeaveOpen(false);
    setPendingHref(null);
    if (target) router.push(target);
  }

  function discardAndLeave() {
    const target = pendingHref;
    setDraft(structuredClone(baseline));
    setSaveError(null);
    setLeaveOpen(false);
    setPendingHref(null);
    if (target) router.push(target);
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1100px] flex-col px-6 py-8 lg:px-10 lg:py-10">
      <PageHeader
        eyebrow="Configuration"
        title="Settings"
        description="Providers, voice, unit prices, spending limits and output. API keys are read from your .env file and are never stored in the app or shown here."
      />

      <div className="mt-8 flex-1 space-y-6">
        <Section title="API keys" description="Paste a key once and press Save. It is written to the .env file in the project folder (readable only by you), used immediately, and never shown again, stored in the database, logged or sent anywhere except the provider. You can also edit .env by hand.">
          <div className="grid gap-3 lg:grid-cols-2">
            <KeyField name="ANTHROPIC_API_KEY" logo="anthropic" set={data.keys.anthropic} usedFor="Writing: Claude models for scripts, storyboards, styles" onChanged={() => void refresh()} />
            <KeyField name="OPENROUTER_API_KEY" logo="openrouter" set={data.keys.openrouter} usedFor="Writing: DeepSeek, MiniMax and other OpenRouter models" onChanged={() => void refresh()} />
            <KeyField name="FAL_KEY" logo="fal" set={data.keys.fal} usedFor="Illustrations (fal.ai)" onChanged={() => void refresh()} />
            <KeyField name="ELEVENLABS_API_KEY" logo="elevenlabs" set={data.keys.elevenlabs} usedFor="Narration and transcription (ElevenLabs)" onChanged={() => void refresh()} />
            <KeyField name="TREG_TOKEN" logo="treg" set={data.keys.treg} usedFor="TikTok trend research (Trend Radar, your treg token; new? go.treg.to/arda)" onChanged={() => void refresh()} />
          </div>
          <p className="mt-3 text-[11.5px] text-muted-foreground">With no keys you can still make complete videos in DEMO mode. Before any paid generation you will see an estimate and set a maximum spend.</p>
        </Section>

        <Section title="Models" description="Model IDs are configurable because providers rename and retire models. The writing model is used for narration drafts, storyboards, research, Polish copy, Fit to duration, translation and AI style drafts.">
          <div className="grid gap-4 sm:grid-cols-2">
            <WritingModelField draft={draft} setDraft={setDraft} />
            <ImageModelField draft={draft} setDraft={setDraft} />
            <Field label="Image-to-video model (fal.ai)" htmlFor="m-i2v" hint="Reserved. Not active in this version: every scene uses free 2.5D pan and zoom motion."><Input id="m-i2v" value={draft.models.imageToVideo} disabled className="h-9 font-mono text-[12.5px]" /></Field>
            <Field label="Transcription model (ElevenLabs)" htmlFor="m-stt"><Input id="m-stt" value={draft.models.transcription} onChange={(e) => set("models", { transcription: e.target.value })} className="h-9 font-mono text-[12.5px]" /></Field>
          </div>
        </Section>

        <Section title="Voice" description="Audio tags such as [whispers] only work on models that interpret them; on others they are removed before synthesis and never spoken. Alignment decides whether caption timing comes from the provider or from per-scene measurement.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Default voice model" htmlFor="m-voice">
              <NativeSelect id="m-voice" value={draft.models.voice} onChange={(e) => set("models", { voice: e.target.value })}>
                {Object.keys(draft.voiceModels).map((m) => <option key={m} value={m}>{m}</option>)}
                {!draft.voiceModels[draft.models.voice] ? <option value={draft.models.voice}>{draft.models.voice}</option> : null}
              </NativeSelect>
            </Field>
            <div />
            <Field label="Default voice ID · English" htmlFor="v-en" hint="Copy a voice ID from your ElevenLabs voice library."><Input id="v-en" value={draft.voice.defaultVoiceId.en} onChange={(e) => set("voice", { defaultVoiceId: { ...draft.voice.defaultVoiceId, en: e.target.value } })} className="h-9 font-mono text-[12.5px]" placeholder="voice id" /></Field>
            <Field label="Default voice ID · Türkçe" htmlFor="v-tr"><Input id="v-tr" value={draft.voice.defaultVoiceId.tr} onChange={(e) => set("voice", { defaultVoiceId: { ...draft.voice.defaultVoiceId, tr: e.target.value } })} className="h-9 font-mono text-[12.5px]" placeholder="voice id" /></Field>
          </div>
          <div className="mt-5 overflow-hidden rounded-xl border border-border">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-background text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Model</th><th className="px-3 py-2 font-medium">Audio tags</th><th className="px-3 py-2 font-medium">Alignment</th><th className="px-3 py-2 font-medium">Max chars</th></tr></thead>
              <tbody>
                {Object.entries(draft.voiceModels).map(([id, caps]) => (
                  <tr key={id} className="border-t border-border/70">
                    <td className="px-4 py-2.5"><div className="font-mono">{id}</div>{caps.note ? <div className="mt-0.5 max-w-md text-[11px] text-muted-foreground">{caps.note}</div> : null}</td>
                    <td className="px-3"><Switch checked={caps.supportsTags} onCheckedChange={(v) => setDraft({ ...draft, voiceModels: { ...draft.voiceModels, [id]: { ...caps, supportsTags: v } } })} aria-label={`${id} supports audio tags`} /></td>
                    <td className="px-3"><Switch checked={caps.supportsAlignment} onCheckedChange={(v) => setDraft({ ...draft, voiceModels: { ...draft.voiceModels, [id]: { ...caps, supportsAlignment: v } } })} aria-label={`${id} returns alignment`} /></td>
                    <td className="px-3"><Input type="number" min={500} value={caps.maxChars ?? ""} onChange={(e) => setDraft({ ...draft, voiceModels: { ...draft.voiceModels, [id]: { ...caps, maxChars: e.target.value ? Number(e.target.value) : undefined } } })} aria-label={`${id} character limit per request`} className="h-8 w-24 text-[12px]" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex gap-2 border-t border-border bg-background p-3">
              <Input value={newModel} onChange={(e) => setNewModel(e.target.value)} placeholder="Add a voice model ID" className="h-8 font-mono text-[12px]" aria-label="New voice model ID" />
              <Button variant="outline" size="sm" disabled={!newModel.trim() || Boolean(draft.voiceModels[newModel.trim()])} onClick={() => { setDraft({ ...draft, voiceModels: { ...draft.voiceModels, [newModel.trim()]: { supportsTags: false, supportsAlignment: false, note: "" } } }); setNewModel(""); }}>Add</Button>
            </div>
          </div>
        </Section>

        <Section title="Unit prices" description="Used for the estimate shown before generation and for the cost report afterwards. Prices are your own estimates; provider billing is the source of truth. Edit them when your plan changes.">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Illustration, per image" htmlFor="p-img"><Num id="p-img" value={draft.prices.imageUsd} step={0.005} min={0} suffix="USD" onChange={(n) => set("prices", { imageUsd: n })} /></Field>
            <Field label="Narration, per 1k characters" htmlFor="p-voice"><Num id="p-voice" value={draft.prices.voicePer1kCharsUsd} step={0.01} min={0} suffix="USD" onChange={(n) => set("prices", { voicePer1kCharsUsd: n })} /></Field>
            <Field label="Claude input, per 1M tokens" htmlFor="p-cin"><Num id="p-cin" value={draft.prices.claudeInputPerMTokUsd} step={0.5} min={0} suffix="USD" onChange={(n) => set("prices", { claudeInputPerMTokUsd: n })} /></Field>
            <Field label="Claude output, per 1M tokens" htmlFor="p-cout"><Num id="p-cout" value={draft.prices.claudeOutputPerMTokUsd} step={0.5} min={0} suffix="USD" onChange={(n) => set("prices", { claudeOutputPerMTokUsd: n })} /></Field>
            <Field label="OpenRouter input, per 1M tokens" htmlFor="p-orin"><Num id="p-orin" value={draft.prices.openRouterInputPerMTokUsd} step={0.01} min={0} suffix="USD" onChange={(n) => set("prices", { openRouterInputPerMTokUsd: n })} /></Field>
            <Field label="OpenRouter output, per 1M tokens" htmlFor="p-orout"><Num id="p-orout" value={draft.prices.openRouterOutputPerMTokUsd} step={0.01} min={0} suffix="USD" onChange={(n) => set("prices", { openRouterOutputPerMTokUsd: n })} /></Field>
            <Field label="Transcription, per minute" htmlFor="p-stt"><Num id="p-stt" value={draft.prices.transcriptionPerMinuteUsd} step={0.05} min={0} suffix="USD" onChange={(n) => set("prices", { transcriptionPerMinuteUsd: n })} /></Field>
          </div>
        </Section>

        <Section title="Cost ceilings and concurrency" description="A generation job never starts without a maximum spend, and it stops before a provider call that would exceed it.">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Max spend per video" htmlFor="l-vid"><Num id="l-vid" value={draft.limits.maxSpendPerVideoUsd} step={0.25} min={0} suffix="USD" onChange={(n) => set("limits", { maxSpendPerVideoUsd: n })} /></Field>
            <Field label="Max spend per batch" htmlFor="l-batch"><Num id="l-batch" value={draft.limits.maxBatchSpendUsd} step={1} min={0} suffix="USD" onChange={(n) => set("limits", { maxBatchSpendUsd: n })} /></Field>
            <Field label="Parallel jobs" htmlFor="l-par" hint="Videos produced at the same time."><Num id="l-par" value={draft.limits.maxParallelJobs} min={1} max={4} onChange={(n) => set("limits", { maxParallelJobs: n })} /></Field>
            <Field label="Image requests in flight" htmlFor="l-img"><Num id="l-img" value={draft.limits.imageConcurrency} min={1} max={6} onChange={(n) => set("limits", { imageConcurrency: n })} /></Field>
            
          </div>
        </Section>

        <Section title="Output" description="Exports are H.264 + AAC. 1080×1920 for 9:16 and 1920×1080 for 16:9, at the frame rate below.">
          <div className="grid gap-4 sm:grid-cols-5">
            <Field label="Frame rate" htmlFor="o-fps"><NativeSelect id="o-fps" value={draft.output.fps} onChange={(e) => set("output", { fps: Number(e.target.value) })}><option value={24}>24 fps</option><option value={30}>30 fps</option><option value={60}>60 fps</option></NativeSelect></Field>
            <Field label="Quality (CRF)" htmlFor="o-crf" hint="Lower is sharper and larger. 23 is a good balance."><Num id="o-crf" value={draft.output.crf} min={12} max={30} onChange={(n) => set("output", { crf: n })} /></Field>
            <Field label="Render threads" htmlFor="o-con" hint="0 picks automatically."><Num id="o-con" value={draft.output.renderConcurrency} min={0} max={16} onChange={(n) => set("output", { renderConcurrency: n })} /></Field>
            <Field label="Music level under voice" htmlFor="o-duck"><Num id="o-duck" value={draft.output.musicDuckLevel} step={0.02} min={0} max={1} onChange={(n) => set("output", { musicDuckLevel: n })} /></Field>
            <Field label="Film grain" htmlFor="o-grain" hint="0 to 1. Adds texture but grows the file: full grain is roughly 8× larger than none."><Num id="o-grain" value={draft.output.grain} step={0.05} min={0} max={1} onChange={(n) => set("output", { grain: n })} /></Field>
          </div>
        </Section>

        <Section title="Speaking pace and defaults" description="Pace drives speaking-time estimates and scene lengths before any audio exists.">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="English words per minute" htmlFor="w-en"><Num id="w-en" value={draft.speaking.wpmEn} min={90} max={220} onChange={(n) => set("speaking", { wpmEn: n })} /></Field>
            <Field label="Türkçe words per minute" htmlFor="w-tr"><Num id="w-tr" value={draft.speaking.wpmTr} min={90} max={220} onChange={(n) => set("speaking", { wpmTr: n })} /></Field>
            <div />
            <Field label="Default language" htmlFor="d-lang"><NativeSelect id="d-lang" value={draft.defaults.language} onChange={(e) => set("defaults", { language: e.target.value as AppSettings["defaults"]["language"] })}>{LANGUAGES.map((l) => <option key={l} value={l}>{l === "tr" ? "Türkçe" : "English"}</option>)}</NativeSelect></Field>
            <Field label="Default style" htmlFor="d-style"><NativeSelect id="d-style" value={draft.defaults.style} onChange={(e) => set("defaults", { style: e.target.value as AppSettings["defaults"]["style"] })}>{styleList.map((s) => <option key={s.id} value={s.id}>{s.name}{s.custom ? " (yours)" : ""}</option>)}</NativeSelect></Field>
            <Field label="Default format" htmlFor="d-fmt"><NativeSelect id="d-fmt" value={draft.defaults.format} onChange={(e) => set("defaults", { format: e.target.value as AppSettings["defaults"]["format"] })}>{FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}</NativeSelect></Field>
            <Field label="Default length (seconds)" htmlFor="d-len"><Num id="d-len" value={draft.defaults.targetSeconds} min={10} max={300} onChange={(n) => set("defaults", { targetSeconds: n })} /></Field>
            <Field label="Default captions" htmlFor="d-cap"><NativeSelect id="d-cap" value={draft.defaults.captionStyle} onChange={(e) => set("defaults", { captionStyle: e.target.value as AppSettings["defaults"]["captionStyle"] })}>{CAPTION_STYLES.map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect></Field>
          </div>
        </Section>

        <Note>Data folder: <span className="font-mono">./data</span> (database, projects, caches). It is git-ignored. Back it up like any project folder.</Note>
      </div>

      <div className="sticky bottom-0 z-30 -mx-6 mt-6 border-t border-border bg-background/95 px-6 py-3 backdrop-blur lg:-mx-10 lg:px-10" role="region" aria-label="Save settings">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5 text-[12.5px]" aria-live="polite">
            {dirty ? (
              <>
                <span className="relative flex size-2 shrink-0" aria-hidden>
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-warning opacity-60" />
                  <span className="relative inline-flex size-2 rounded-full bg-warning" />
                </span>
                <span className="font-medium text-foreground">{invalid ? "Unsaved changes — fix the invalid values before saving" : "Unsaved changes"}</span>
                <span className="hidden text-muted-foreground md:inline">Leaving this page will ask whether to save or discard them.</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
                <span className="text-muted-foreground">All settings saved</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            {dirty ? (
              <Button type="button" variant="ghost" size="sm" onClick={discard} disabled={saving}>
                <RotateCcw className="size-3.5" data-icon="inline-start" /> Discard
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={() => void save()} disabled={!dirty || saving || invalid} className="min-w-[128px]" title="Save changes (⌘S / Ctrl+S)">
              <Save data-icon="inline-start" /> {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
        {saveError ? <p role="alert" className="mt-2 text-[11.5px] text-destructive">{saveError}</p> : null}
      </div>

      <Dialog open={leaveOpen} onOpenChange={(open) => { if (!open) closeLeave(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Save your changes?</DialogTitle>
            <DialogDescription>
              You have unsaved settings changes. If you leave now, they will be lost. Save them before continuing?
            </DialogDescription>
          </DialogHeader>
          {invalid ? (
            <ErrorNote>Some values are invalid, so saving is disabled. Stay and fix them, or discard your changes to leave.</ErrorNote>
          ) : null}
          {saveError ? <ErrorNote>{saveError}</ErrorNote> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeLeave} disabled={saving}>Stay on page</Button>
            <Button type="button" variant="ghost" onClick={discardAndLeave} disabled={saving}>Discard changes</Button>
            <Button type="button" onClick={() => void saveAndLeave()} disabled={saving || invalid}>{saving ? "Saving…" : "Save & leave"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
