"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, CircleDashed, ImagePlus, Loader2, Lock, LockOpen, Music, RefreshCw, Scissors, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { mediaUrl, useApi } from "@/components/common/api";
import { Bar } from "@/components/common/Bar";
import type { Bundle, BundleScene } from "@/components/common/types";
import { ErrorNote, Field, NativeSelect, Note } from "@/components/common/ui";
import { StylePicker } from "@/components/wizard/StylePicker";
import { CaptionDesigner } from "@/components/common/CaptionDesigner";
import { useStyles } from "@/components/common/styles";
import { TONE_CLASS, sceneBadge } from "./sceneStatus";
import { buildImagePrompt, getPreset } from "@/shared/styles";
import { formatBytes, formatDuration, formatUsd, timeAgo } from "@/shared/format";
import { countWords, normalizeScript } from "@/shared/script";
import { CAPTION_STYLES, MOTIONS, TRANSITIONS, type CaptionLook, type CaptionStyle, type Format, type StyleId } from "@/shared/types";
import { cn } from "@/lib/utils";

export interface Ops {
  patchProject: (patch: Record<string, unknown>) => Promise<boolean>;
  patchScene: (id: string, patch: Record<string, unknown>) => Promise<boolean>;
  sceneOp: (op: Record<string, unknown>) => Promise<boolean>;
  action: (body: Record<string, unknown>, ok?: string) => Promise<Bundle | undefined>;
  uploadSceneImage: (id: string, file: File) => Promise<void>;
  importFile: (kind: "music" | "reference", file: File) => Promise<void>;
  askRegenerate: (id: string) => void;
  openRewrite: (mode: "polish" | "fit") => void;
  rebuild: () => Promise<void>;
}

const CAPTION_LABEL: Record<CaptionStyle, string> = { auto: "Automatic (follows style)", phrase: "Phrase with highlighted word", word: "One word at a time", classic: "Classic subtitles", off: "No captions" };

function FilePick({ accept, onFile, children, disabled }: { accept: string; onFile: (f: File) => void; children: React.ReactNode; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="outline" size="sm" disabled={disabled} onClick={() => ref.current?.click()}>{children}</Button>
      <input ref={ref} type="file" accept={accept} className="sr-only" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
    </>
  );
}

function SceneTab({ bundle, scene, ops }: { bundle: Bundle; scene: BundleScene; ops: Ops }) {
  const { project } = bundle;
  const { styles } = useStyles();
  const locked = project.keepScript;
  const [text, setText] = useState(scene.text);
  const [prompt, setPrompt] = useState(scene.visualPrompt);
  const [notes, setNotes] = useState(scene.notes);
  const [dur, setDur] = useState((scene.durationMs / 1000).toFixed(1));
  const ta = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [busyImg, setBusyImg] = useState(false);

  useEffect(() => setText(scene.text), [scene.text]);
  useEffect(() => setPrompt(scene.visualPrompt), [scene.visualPrompt]);
  useEffect(() => setNotes(scene.notes), [scene.notes]);
  useEffect(() => setDur((scene.durationMs / 1000).toFixed(1)), [scene.durationMs]);

  const badge = sceneBadge(scene, bundle.sceneNeeds[scene.id]);
  const src = mediaUrl(project.id, scene.imageAssetId);
  const style = scene.styleOverride ?? project.style;
  const full = buildImagePrompt({ visualPrompt: prompt, presetId: style, bible: project.options.styleBible, format: project.format });
  const betweenWords = /\s/.test(text[caret - 1] ?? "") || /\s/.test(text[caret] ?? "");
  const canSplit = betweenWords && caret > 0 && caret < text.length && countWords(text.slice(0, caret)) >= 1 && countWords(text.slice(caret)) >= 1;
  const commitDur = () => {
    const n = Number(dur);
    if (Number.isFinite(n) && Math.abs(n * 1000 - scene.durationMs) > 20) void ops.patchScene(scene.id, { durationMs: Math.round(n * 1000) });
    else setDur((scene.durationMs / 1000).toFixed(1));
  };
  const nudge = (d: number) => void ops.patchScene(scene.id, { durationMs: Math.max(800, Math.round(scene.durationMs + d)) });
  const startS = scene.startMs / 1000;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-semibold">Scene {scene.idx + 1}</h3>
          <p className="font-mono text-[11px] text-muted-foreground">{startS.toFixed(1)}s → {(startS + scene.durationMs / 1000).toFixed(1)}s</p>
        </div>
        <span className={cn("rounded-full border px-2.5 py-0.5 text-[11px] font-medium", TONE_CLASS[badge.tone])}>{badge.label}</span>
      </div>

      <div className="flex gap-3">
        <div className={cn("relative shrink-0 overflow-hidden rounded-xl border border-border", project.format === "9:16" ? "h-40 w-[90px]" : "h-[90px] w-40")} style={{ background: getPreset(style).palette.paper }}>
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={`Scene ${scene.idx + 1} illustration`} className="h-full w-full object-cover" />
          ) : <div className="grid h-full place-items-center text-[10px] text-muted-foreground">No image yet</div>}
          {scene.imageStatus === "generating" ? <div className="absolute inset-0 grid place-items-center bg-black/50"><Loader2 className="size-5 animate-spin text-white" /></div> : null}
        </div>
        <div className="flex flex-1 flex-col gap-2">
          <Button variant="outline" size="sm" disabled={scene.imageSource === "uploaded" || scene.imageStatus === "generating" || Boolean(bundle.activeJob)} onClick={() => ops.askRegenerate(scene.id)}><RefreshCw data-icon="inline-start" /> Regenerate this scene</Button>
          <FilePick accept="image/png,image/jpeg,image/webp" disabled={busyImg || Boolean(bundle.activeJob)} onFile={async (f) => { setBusyImg(true); await ops.uploadSceneImage(scene.id, f); setBusyImg(false); }}>{busyImg ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <ImagePlus data-icon="inline-start" />} Replace with my image</FilePick>
          {scene.imageSource === "uploaded" ? <p className="text-[11px] text-muted-foreground">Uploaded images are never regenerated or overwritten.</p> : null}
          {scene.error ? <p className="text-[11px] leading-snug text-destructive">{scene.error}</p> : null}
        </div>
      </div>

      <Field label="Spoken text" htmlFor="scene-text" hint={locked ? "Locked by Keep Original Script. You can still split or merge scenes: the words and their order never change." : "Editing changes the script and makes narration stale."}>
        <Textarea
          id="scene-text"
          ref={ta}
          value={text}
          readOnly={locked}
          rows={5}
          onChange={(e) => setText(e.target.value)}
          onSelect={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart)}
          onClick={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart)}
          onKeyUp={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart)}
          onBlur={() => !locked && text.trim() !== scene.text.trim() && void ops.patchScene(scene.id, { text })}
          className={cn("resize-y text-[13px] leading-relaxed", locked && "bg-muted/40")}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={!canSplit || Boolean(bundle.activeJob)} onClick={() => void ops.sceneOp({ op: "split", sceneId: scene.id, charOffset: caret })} title="Click between two words where the new scene should begin"><Scissors data-icon="inline-start" /> Split at cursor</Button>
        <Button variant="outline" size="sm" disabled={scene.idx === bundle.scenes.length - 1 || Boolean(bundle.activeJob)} onClick={() => void ops.sceneOp({ op: "merge", sceneId: scene.id })}>Merge with next</Button>
      </div>

      <Field label="Duration" htmlFor="scene-dur" hint={project.audio ? "Narration exists, so the total stays equal to its length: time is traded with the neighbouring scene." : "Estimated from speaking pace until narration is generated."}>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="icon-sm" aria-label="Shorter by 0.1 seconds" onClick={() => nudge(-100)}>−</Button>
          <Input id="scene-dur" value={dur} inputMode="decimal" onChange={(e) => setDur(e.target.value)} onBlur={commitDur} onKeyDown={(e) => e.key === "Enter" && commitDur()} className="h-8 w-20 text-center tabular-nums" />
          <span className="text-[12px] text-muted-foreground">sec</span>
          <Button variant="outline" size="icon-sm" aria-label="Longer by 0.1 seconds" onClick={() => nudge(100)}>+</Button>
        </div>
      </Field>

      <Field label="Visual prompt" htmlFor="scene-prompt" hint="Describe the image. The style scaffold is added automatically.">
        <Textarea id="scene-prompt" value={prompt} rows={4} onChange={(e) => setPrompt(e.target.value)} onBlur={() => prompt !== scene.visualPrompt && void ops.patchScene(scene.id, { visualPrompt: prompt })} className="resize-y text-[13px] leading-relaxed" />
      </Field>
      <details className="-mt-2 text-[11.5px] text-muted-foreground">
        <summary className="cursor-pointer">Full prompt sent to the image model</summary>
        <p className="mt-1.5 leading-relaxed">{full.prompt}</p>
        <p className="mt-1.5 leading-relaxed"><span className="text-foreground/70">Avoid:</span> {full.negative}</p>
      </details>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Transition in" htmlFor="scene-trans">
          <NativeSelect id="scene-trans" disabled={scene.idx === 0} value={scene.transition} onChange={(e) => void ops.patchScene(scene.id, { transition: e.target.value })}>
            {TRANSITIONS.map((t) => <option key={t} value={t}>{t}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Motion" htmlFor="scene-motion">
          <NativeSelect id="scene-motion" value={scene.motion} onChange={(e) => void ops.patchScene(scene.id, { motion: e.target.value })}>
            {MOTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
          </NativeSelect>
        </Field>
      </div>
      <Field label="Style override" htmlFor="scene-style" hint="Changing this regenerates only this scene.">
        <NativeSelect id="scene-style" value={scene.styleOverride ?? ""} onChange={(e) => void ops.patchScene(scene.id, { styleOverride: e.target.value || null })}>
          <option value="">Project style ({getPreset(project.style).name})</option>
          {styles.map((s) => <option key={s.id} value={s.id}>{s.name}{s.custom ? " (yours)" : ""}</option>)}
        </NativeSelect>
      </Field>
      <Field label="Notes" htmlFor="scene-notes">
        <Textarea id="scene-notes" value={notes} rows={2} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== scene.notes && void ops.patchScene(scene.id, { notes })} className="text-[12.5px]" placeholder="Private to you. Never sent to a provider." />
      </Field>
    </div>
  );
}

function ScriptTab({ bundle, ops }: { bundle: Bundle; ops: Ops }) {
  const { project } = bundle;
  const [text, setText] = useState(project.scriptText);
  useEffect(() => setText(project.scriptText), [project.scriptText]);
  const locked = project.keepScript;
  const dirty = normalizeScript(text) !== normalizeScript(project.scriptText);
  const differs = normalizeScript(project.scriptOriginal) !== normalizeScript(project.scriptText);
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-2xl border border-border bg-background p-3.5">
        <Switch checked={locked} onCheckedChange={(v) => void ops.patchProject({ keepScript: v })} aria-label="Keep Original Script" className="mt-0.5" disabled={Boolean(bundle.activeJob)} />
        <div>
          <div className="flex items-center gap-1.5 text-[13px] font-medium">{locked ? <Lock className="size-3.5 text-primary" /> : <LockOpen className="size-3.5 text-warning" />} Keep Original Script</div>
          <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">{locked ? "On: spoken text is never paraphrased, shortened or rewritten automatically." : "Off: you may edit the narration. Rewrites still show a diff first."}</p>
        </div>
      </div>

      <div className={cn("flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px]", bundle.verbatim.ok ? "border-success/30 bg-success/5 text-success" : "border-warning/40 bg-warning/10 text-warning")}>
        {bundle.verbatim.ok ? <Check className="size-4 shrink-0" /> : <AlertTriangle className="size-4 shrink-0" />}
        <span className="flex-1">{bundle.scenes.length === 0 ? "No storyboard yet." : bundle.verbatim.ok ? `Scenes match the script word for word (${bundle.verbatim.sceneWords} words).` : "The storyboard no longer matches the script."}</span>
        {!bundle.verbatim.ok && bundle.scenes.length ? <Button size="xs" variant="outline" onClick={() => void ops.rebuild()}>Rebuild storyboard</Button> : null}
      </div>

      <Textarea value={text} readOnly={locked} onChange={(e) => setText(e.target.value)} rows={12} aria-label="Script" className={cn("resize-y text-[13px] leading-relaxed", locked && "bg-muted/40")} />
      <div className="flex flex-wrap items-center gap-2">
        {dirty ? <Button size="sm" onClick={() => void ops.patchProject({ scriptText: text })}>Save script</Button> : null}
        {dirty ? <Button size="sm" variant="ghost" onClick={() => setText(project.scriptText)}>Discard</Button> : null}
        <span className="ml-auto text-[11.5px] tabular-nums text-muted-foreground">{countWords(text)} words · ≈ {formatDuration(bundle.speaking.estimatedMs)}</span>
      </div>
      {bundle.tagWarnings.length ? <Note tone="warn">{bundle.tagWarnings[0].message}{bundle.tagWarnings.length > 1 ? ` (+${bundle.tagWarnings.length - 1} more)` : ""}</Note> : null}

      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button variant="outline" size="sm" onClick={() => ops.openRewrite("polish")} disabled={Boolean(bundle.activeJob)}>Polish copy</Button>
        <Button variant="outline" size="sm" onClick={() => ops.openRewrite("fit")} disabled={Boolean(bundle.activeJob)}>Fit to duration</Button>
        <Button variant="outline" size="sm" disabled={!differs || Boolean(bundle.activeJob)} onClick={() => void ops.action({ action: "preserve_verbatim" }, "Original script restored and locked")}>Preserve verbatim</Button>
      </div>
      {bundle.versions.length ? (
        <Field label="Version history" htmlFor="versions" hint="Every rewrite, edit and reorder saves the previous script first.">
          <NativeSelect id="versions" value="" onChange={(e) => e.target.value && void ops.action({ action: "restore_script", versionId: e.target.value }, "Version restored")}>
            <option value="">Restore a previous version…</option>
            {bundle.versions.map((v) => <option key={v.id} value={v.id}>{v.label} · {v.words} words · {timeAgo(v.createdAt)}</option>)}
          </NativeSelect>
        </Field>
      ) : null}
    </div>
  );
}

/** Edits are saved after a short pause, so dragging a colour picker does not send a request per pixel. */
function CaptionLookField({ bundle, ops }: { bundle: Bundle; ops: Ops }) {
  const { project } = bundle;
  const saved = project.options.captionLook ?? {};
  const savedKey = JSON.stringify(saved);
  const [look, setLook] = useState<CaptionLook>(saved);
  const pending = useRef(false);
  useEffect(() => {
    if (!pending.current) setLook(JSON.parse(savedKey) as CaptionLook);
  }, [savedKey]);
  useEffect(() => {
    if (JSON.stringify(look) === savedKey) {
      pending.current = false;
      return;
    }
    pending.current = true;
    const t = setTimeout(() => {
      void ops.patchProject({ options: { captionLook: look } }).finally(() => {
        pending.current = false;
      });
    }, 450);
    return () => clearTimeout(t);
  }, [look, savedKey, ops]);
  return (
    <details className="group rounded-2xl border border-border bg-background p-3.5" open>
      <summary className="cursor-pointer text-[13px] font-medium">Caption look <span className="font-normal text-muted-foreground">· font, case, colours, background, size</span></summary>
      <div className="mt-4">
        <CaptionDesigner look={look} onChange={setLook} styleId={project.style} captionStyle={project.options.captionStyle} language={project.language} format={project.format} />
      </div>
      <p className="mt-3 text-[11.5px] text-muted-foreground">Captions are drawn at render time, so changing them never regenerates images. The finished video needs a re-render.</p>
    </details>
  );
}

interface ModelRow { id: string; label: string; unit: string; perImageUsd: number }

function ImageModelField({ bundle, ops }: { bundle: Bundle; ops: Ops }) {
  const { data } = useApi<{ models: ModelRow[] }>("/api/image-models");
  const { project, settings } = bundle;
  if (project.demo) return <Field label="Illustrations"><p className="rounded-lg border border-border bg-background px-3 py-2 text-[12.5px] text-muted-foreground">DEMO art, generated on this Mac. Free.</p></Field>;
  const models = data?.models ?? [];
  const current = settings.imageModel;
  const known = models.some((m) => m.id === current);
  const money = (n: number) => (n < 0.1 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);
  return (
    <Field label="Illustration model" htmlFor="look-img" hint="Changing it marks every illustration stale. Nothing regenerates, and nothing is billed, until you approve a run.">
      <NativeSelect id="look-img" disabled={Boolean(bundle.activeJob)} value={current} onChange={(e) => void ops.patchProject({ options: { imageModel: e.target.value } })}>
        {!known ? <option value={current}>{current} · price from Settings</option> : null}
        {models.map((m) => <option key={m.id} value={m.id}>{m.label} · ≈ {money(m.perImageUsd)} per image{m.unit === "usage" ? " (assumed)" : ""}</option>)}
      </NativeSelect>
    </Field>
  );
}

function LookTab({ bundle, ops }: { bundle: Bundle; ops: Ops }) {
  const { project } = bundle;
  const bible = project.options.styleBible;
  const [notes, setNotes] = useState(bible.characterNotes);
  const [extra, setExtra] = useState(bible.extraPrompt);
  useEffect(() => setNotes(bible.characterNotes), [bible.characterNotes]);
  useEffect(() => setExtra(bible.extraPrompt), [bible.extraPrompt]);
  const music = bundle.assets.find((a) => a.id === project.options.music.assetId);
  const refs = bible.referenceAssetIds.map((id) => bundle.assets.find((a) => a.id === id)).filter((a): a is NonNullable<typeof a> => Boolean(a));
  const busy = Boolean(bundle.activeJob);
  return (
    <div className="space-y-6">
      <Field label="Style" hint="Changing the style marks every illustration stale. Nothing regenerates until you approve it.">
        <StylePicker value={project.style} onChange={(s: StyleId) => void ops.patchProject({ style: s })} />
      </Field>
      <Field label="Style bible" hint="Notes and references that every scene prompt inherits. Reference images are used when the image model supports them; consistency is not guaranteed.">
        <div className="space-y-2">
          <Textarea value={notes} rows={3} placeholder="Recurring characters and motifs, e.g. “the printer: older man, round spectacles, ink-stained apron”" aria-label="Character and motif notes" onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== bible.characterNotes && void ops.patchProject({ options: { styleBible: { ...bible, characterNotes: notes } } })} className="text-[12.5px]" />
          <Textarea value={extra} rows={2} placeholder="Extra prompt added to every scene" aria-label="Extra prompt" onChange={(e) => setExtra(e.target.value)} onBlur={() => extra !== bible.extraPrompt && void ops.patchProject({ options: { styleBible: { ...bible, extraPrompt: extra } } })} className="text-[12.5px]" />
          <div className="flex flex-wrap items-center gap-2">
            {refs.map((r) => (
              <div key={r.id} className="group relative size-14 overflow-hidden rounded-lg border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mediaUrl(project.id, r.id) ?? ""} alt="Style reference" className="h-full w-full object-cover" />
                <button type="button" aria-label="Remove reference" onClick={() => void ops.patchProject({ options: { styleBible: { ...bible, referenceAssetIds: bible.referenceAssetIds.filter((x) => x !== r.id) } } })} className="absolute right-0.5 top-0.5 hidden rounded bg-black/70 p-0.5 text-white group-hover:block focus-visible:block"><X className="size-3" /></button>
              </div>
            ))}
            {refs.length < 6 ? <FilePick accept="image/png,image/jpeg,image/webp" disabled={busy} onFile={(f) => ops.importFile("reference", f)}><Upload data-icon="inline-start" /> Add reference</FilePick> : null}
          </div>
        </div>
      </Field>

      <ImageModelField bundle={bundle} ops={ops} />

      <div className="grid grid-cols-2 gap-3">
        <Field label="Captions" htmlFor="look-cap">
          <NativeSelect id="look-cap" value={project.options.captionStyle} onChange={(e) => void ops.patchProject({ options: { captionStyle: e.target.value as CaptionStyle } })}>
            {CAPTION_STYLES.map((c) => <option key={c} value={c}>{CAPTION_LABEL[c]}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Format" htmlFor="look-fmt" hint="Illustrations are composed per format.">
          <NativeSelect id="look-fmt" value={project.format} onChange={(e) => void ops.patchProject({ format: e.target.value as Format })}>
            <option value="9:16">9:16 vertical</option>
            <option value="16:9">16:9 wide</option>
          </NativeSelect>
        </Field>
      </div>
      {project.options.captionStyle !== "off" ? <CaptionLookField bundle={bundle} ops={ops} /> : null}

      <div className="space-y-3 rounded-2xl border border-border bg-background p-3.5">
        <label className="flex items-center justify-between gap-3 text-[13px]">Title over the first scene <Switch checked={project.options.hookTitle} onCheckedChange={(v) => void ops.patchProject({ options: { hookTitle: v } })} aria-label="Title card" /></label>
        <label className="flex items-center justify-between gap-3 text-[13px]">Background music (ducked under voice) <Switch checked={project.options.music.enabled} onCheckedChange={(v) => void ops.patchProject({ options: { music: { enabled: v, assetId: project.options.music.assetId } } })} aria-label="Background music" /></label>
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
          <Music className="size-3.5" />
          {music ? <span>{music.meta.synthetic ? "DEMO ambient bed (synthetic)" : String(music.meta.name ?? "Your track")}</span> : <span>{project.demo ? "A quiet synthetic bed is generated in DEMO." : "No track yet. Only music you have the rights to use."}</span>}
          <FilePick accept="audio/mpeg,audio/wav,audio/mp4,.mp3,.wav,.m4a" disabled={busy} onFile={(f) => ops.importFile("music", f)}><Upload data-icon="inline-start" /> Upload track</FilePick>
        </div>
      </div>
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">Language ({project.language === "tr" ? "Türkçe" : "English"}), voice and DEMO mode are fixed once a storyboard exists. Start a new video to change them.</p>
    </div>
  );
}

function PipelineTab({ bundle }: { bundle: Bundle }) {
  const { project, job, jobSteps, logs } = bundle;
  const actual = project.costs.actual;
  const est = bundle.plan?.estimate ?? project.costs.estimate;
  const r = project.render;
  const icon = (s: string) =>
    s === "done" ? <Check className="size-3.5 text-success" /> : s === "running" ? <Loader2 className="size-3.5 animate-spin text-primary" /> : s === "failed" ? <X className="size-3.5 text-destructive" /> : s === "skipped" ? <Check className="size-3.5 text-muted-foreground" /> : <CircleDashed className="size-3.5 text-muted-foreground" />;
  const order = ["audio", "visuals", "assemble", "render", "validate", "export"];
  const sorted = [...jobSteps].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return (
    <div className="space-y-6">
      {job ? (
        <section aria-label="Latest job" className="space-y-3">
          <div className="flex items-center justify-between"><h3 className="text-[13px] font-semibold">Latest job</h3><span className="font-mono text-[11px] text-muted-foreground">{job.type} · {job.status} · {timeAgo(job.updatedAt)}</span></div>
          <Bar value={job.status === "succeeded" ? 1 : job.progress} tone={job.status === "failed" ? "warning" : job.status === "succeeded" ? "success" : "primary"} label="Job progress" />
          {job.message ? <p className="text-[12px] text-muted-foreground">{job.message}</p> : null}
          {job.error ? <ErrorNote>{job.error}</ErrorNote> : null}
          <ul className="space-y-1.5 text-[12.5px]">
            {sorted.map((s) => (
              <li key={s.id} className="flex items-start gap-2.5">
                <span className="mt-0.5">{icon(s.status)}</span>
                <div className="min-w-0"><span className="capitalize">{s.name}</span>{s.detail ? <span className="text-muted-foreground"> · {s.detail}</span> : null}{s.error ? <div className="text-destructive">{s.error}</div> : null}</div>
              </li>
            ))}
          </ul>
          {logs.length ? (
            <details className="text-[11px]"><summary className="cursor-pointer text-muted-foreground">Log ({logs.length})</summary>
              <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-border bg-background p-2.5 font-mono leading-relaxed text-muted-foreground">{logs.map((l) => `${new Date(l.ts).toLocaleTimeString()} ${l.level === "info" ? " " : l.level === "warn" ? "!" : "✗"} ${l.message}`).join("\n")}</pre>
            </details>
          ) : null}
        </section>
      ) : <Note>No generation has run yet. Approve generation from the top bar when the storyboard looks right.</Note>}

      <section aria-label="Costs" className="space-y-3">
        <h3 className="text-[13px] font-semibold">Cost</h3>
        {project.demo ? <Note>DEMO mode: no paid provider calls. Cost is $0.00.</Note> : (
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-border bg-background p-3"><div className="eyebrow">Estimated</div><div className="mt-1 text-[16px] font-semibold tabular-nums">{est ? formatUsd(est.totalUsd) : "—"}</div><div className="text-[10.5px] text-muted-foreground">before generation</div></div>
            <div className="rounded-xl border border-border bg-background p-3"><div className="eyebrow">Actual usage</div><div className="mt-1 text-[16px] font-semibold tabular-nums">{actual ? formatUsd(actual.totalUsd) : "—"}</div><div className="text-[10.5px] text-muted-foreground">{actual ? (actual.lines.every((l) => l.basis === "measured-units") ? "billed units × your prices" : "includes estimated lines") : "after generation"}</div></div>
          </div>
        )}
        {actual?.lines.length ? (
          <ul className="divide-y divide-border/70 text-[12px]">
            {actual.lines.map((l) => <li key={l.id} className="flex items-center justify-between gap-3 py-1.5"><span className="min-w-0 truncate">{l.label}</span><span className="shrink-0 tabular-nums">{formatUsd(l.totalUsd)} <span className="text-muted-foreground">{l.basis === "measured-units" ? "measured units" : "estimated"}</span></span></li>)}
          </ul>
        ) : null}
        {job?.maxSpendCents != null && !project.demo ? <p className="text-[11.5px] text-muted-foreground">Last run: {(job.spentCents / 100).toFixed(2)} of {(job.maxSpendCents / 100).toFixed(2)} USD ceiling used.</p> : null}
        <p className="text-[11px] leading-snug text-muted-foreground">Prices come from Settings. Providers other than ElevenLabs do not report billed cost, so those lines stay labelled “estimated”.</p>
      </section>

      {project.audio ? (
        <section aria-label="Audio" className="space-y-1.5 text-[12.5px]">
          <h3 className="text-[13px] font-semibold">Narration</h3>
          <dl className="grid grid-cols-[110px_1fr] gap-y-1">
            <dt className="text-muted-foreground">Source</dt><dd>{project.audio.userSupplied ? "Your recording (authoritative)" : `${project.audio.provider}${project.audio.model ? ` · ${project.audio.model}` : ""}`}</dd>
            <dt className="text-muted-foreground">Length</dt><dd>{formatDuration(project.audio.durationMs)} measured</dd>
            <dt className="text-muted-foreground">Word timing</dt><dd>{project.audio.timingSource}{project.audio.approximateTiming ? " (approximate)" : ""}</dd>
          </dl>
        </section>
      ) : null}

      {r ? (
        <section aria-label="Validation" className="space-y-2">
          <div className="flex items-center justify-between"><h3 className="text-[13px] font-semibold">Validation</h3><span className={cn("text-[11px]", r.validation.ok ? "text-success" : "text-destructive")}>{r.validation.ok ? "All checks passed" : "Some checks failed"}</span></div>
          <ul className="space-y-1 text-[12px]">
            {r.validation.checks.map((c) => <li key={c.name} className="flex items-start gap-2">{c.ok ? <Check className="mt-0.5 size-3.5 shrink-0 text-success" /> : <X className="mt-0.5 size-3.5 shrink-0 text-destructive" />}<span><span>{c.name}</span> <span className="text-muted-foreground">· {c.detail}</span></span></li>)}
          </ul>
          <p className="text-[11px] text-muted-foreground">{r.width}×{r.height} · {r.fps} fps · {formatBytes(r.sizeBytes)} · rendered {timeAgo(r.renderedAt)}</p>
        </section>
      ) : null}
    </div>
  );
}

export function DetailsPane({ bundle, scene, ops, tab, onTab }: { bundle: Bundle; scene: BundleScene | null; ops: Ops; tab: string; onTab: (t: string) => void }) {
  return (
    <Tabs value={tab} onValueChange={(v) => onTab(String(v))} className="min-h-0 flex-1 gap-0">
      <div className="border-b border-border px-3 pt-3">
        <TabsList variant="line" className="w-full justify-start gap-1">
          {[["scene", "Scene"], ["script", "Script"], ["look", "Look"], ["pipeline", "Pipeline"]].map(([v, l]) => <TabsTrigger key={v} value={v} className="flex-none px-3">{l}</TabsTrigger>)}
        </TabsList>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <TabsContent value="scene">{scene ? <SceneTab key={scene.id} bundle={bundle} scene={scene} ops={ops} /> : <Note>Select a scene to edit it.</Note>}</TabsContent>
        <TabsContent value="script"><ScriptTab bundle={bundle} ops={ops} /></TabsContent>
        <TabsContent value="look"><LookTab bundle={bundle} ops={ops} /></TabsContent>
        <TabsContent value="pipeline"><PipelineTab bundle={bundle} /></TabsContent>
      </div>
    </Tabs>
  );
}
