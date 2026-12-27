"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Download, FileSpreadsheet, Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, useApi } from "@/components/common/api";
import { ErrorNote, Field, Note, PageHeader } from "@/components/common/ui";
import { VoicePicker } from "@/components/common/Confirmations";
import { ImageModelPicker } from "@/components/common/ImageModelPicker";
import { formatUsd } from "@/shared/format";
import { toCsv } from "@/shared/csv";
import { SAMPLE_SCRIPTS } from "@/shared/samples";
import type { PreviewRow } from "@/lib/batch";
import type { BatchRowIssue } from "@/shared/batch";
import type { Language } from "@/shared/types";

interface Preview {
  rows: PreviewRow[];
  issues: BatchRowIssue[];
  totals: { rows: number; estimateUsd: number; demoRows: number };
  ceilingUsd: number;
  suggestedMaxSpendCents: number;
  maxParallel: number;
  imageModel?: string;
  imageUsd?: number;
  keys: { anthropic: boolean; openrouter: boolean; fal: boolean; elevenlabs: boolean };
}

const TEMPLATE = toCsv([
  ["title", "mode", "source_or_text", "language", "style", "duration_seconds", "format", "caption_style", "voice_id", "demo", "keep_script", "hook_title", "music"],
  ...SAMPLE_SCRIPTS.map((s) => [s.title, "script", s.script, s.language, s.style, 45, "9:16", "auto", "", "", "true", "true", ""]),
  ["Why the Silk Road mattered", "topic", "Why the Silk Road mattered for ideas as much as goods", "en", "vintage-engraving", 60, "", "", "", "", "", "", ""],
  ["Article example", "url", "https://example.com/some-public-article", "en", "minimal-illustrated", 60, "", "", "", "", "", "", ""],
]);

export function BatchNew() {
  const router = useRouter();
  const [csv, setCsv] = useState("");
  const [demo, setDemo] = useState(true);
  const [name, setName] = useState("");
  const [maxParallel, setMaxParallel] = useState(1);
  const [maxUsd, setMaxUsd] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"preview" | "start" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imageModel, setImageModel] = useState("");
  const [langOk, setLangOk] = useState<Partial<Record<Language, boolean>>>({});
  const [voice, setVoice] = useState<Partial<Record<Language, { id: string; label: string; ok: boolean }>>>({});
  const file = useRef<HTMLInputElement>(null);
  const { data: health } = useApi<{ allKeys: boolean }>("/api/health");
  const touched = useRef(false);

  useEffect(() => {
    if (health && !touched.current) setDemo(!health.allKeys);
  }, [health]);

  useEffect(() => {
    if (!csv.trim()) {
      setPreview(null);
      return;
    }
    const t = setTimeout(async () => {
      setBusy("preview");
      setError(null);
      try {
        const p = await api<Preview>("/api/batches/preview", { method: "POST", json: { csv, demo, imageModel } });
        setPreview(p);
        setMaxParallel((m) => Math.min(m, 4) || p.maxParallel);
        setMaxUsd((cur) => (cur === "" || !touched.current ? (p.suggestedMaxSpendCents / 100).toFixed(2) : cur));
      } catch (e) {
        setPreview(null);
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(null);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [csv, demo, imageModel]);

  const allDemo = preview ? preview.rows.every((r) => r.effectiveDemo) : demo;
  const cents = Math.round(Number(maxUsd) * 100);
  const lowCap = preview && !allDemo && (!Number.isFinite(cents) || cents < Math.ceil(preview.totals.estimateUsd * 100));
  const highCap = preview && !allDemo && cents > preview.ceilingUsd * 100;
  const fatal = preview?.issues.some((i) => i.line === 1 && !preview.rows.length);
  const groups = useMemo(() => {
    const out = new Map<Language, { count: number; needsVoice: number }>();
    for (const r of preview?.rows ?? []) {
      const g = out.get(r.language) ?? { count: 0, needsVoice: 0 };
      g.count++;
      if (!r.voiceId) g.needsVoice++;
      out.set(r.language, g);
    }
    return [...out.entries()];
  }, [preview]);
  const confirmedAll = groups.length > 0 && groups.every(([l, g]) => langOk[l] && (g.needsVoice === 0 || voice[l]?.ok));
  const modelOk = allDemo || imageModel !== "";
  const canStart = Boolean(preview && preview.rows.length && !lowCap && !highCap && !fatal && busy === null && confirmedAll && modelOk);
  const download = useMemo(() => `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`, []);

  async function start() {
    setBusy("start");
    setError(null);
    try {
      const out = await api<{ batchId: string; results: { state: string; message: string }[] }>("/api/batches", { method: "POST", json: {
          csv,
          name: name || "Batch",
          demo,
          maxParallel,
          maxSpendCents: allDemo ? 0 : cents,
          confirmed: confirmedAll,
          imageModel: allDemo ? "" : imageModel,
          voices: Object.fromEntries(groups.filter(([l]) => voice[l]?.ok).map(([l]) => [l, voice[l]!.id])),
          voiceLabels: Object.fromEntries(groups.filter(([l]) => voice[l]?.ok).map(([l]) => [l, voice[l]!.label])),
        },
      });
      const blocked = out.results.filter((r) => r.state === "blocked").length;
      if (blocked) toast.warning(`${blocked} row(s) could not start. Details are on the batch page.`);
      router.push(`/batches/${out.batchId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 lg:px-10 lg:py-10">
      <Link href="/new" className="mb-4 inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> New Video</Link>
      <PageHeader eyebrow="Batch production" title="Many videos from one CSV" description="One row per video. You see the cost of the whole batch first and set a maximum before anything is billed. Script rows start straight away; topic and URL rows draft narration and wait for your approval." />

      <div className="mt-8 space-y-6">
        <Note>Columns: <span className="font-mono">title, mode, source_or_text, language, style, duration_seconds</span> (required) and optional <span className="font-mono">format, caption_style, voice_id, demo, keep_script, hook_title, music</span>. Modes: script, topic, url. Document and audio need file uploads, so use New Video for those. Comma, semicolon and tab delimiters all work.</Note>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => file.current?.click()}><FileSpreadsheet data-icon="inline-start" /> Choose a CSV file</Button>
          <input ref={file} type="file" accept=".csv,text/csv,.tsv,text/plain" className="sr-only" tabIndex={-1} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); e.target.value = ""; }} />
          <a href={download} download="kumquat-batch-template.csv" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] text-lilac hover:underline"><Download className="size-3.5" /> Download a template</a>
        </div>
        <Field label="CSV" htmlFor="csv"><Textarea id="csv" value={csv} onChange={(e) => setCsv(e.target.value)} rows={8} placeholder="Paste CSV here, or choose a file above" className="font-mono text-[12px] leading-relaxed" /></Field>

        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {busy === "preview" ? <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Reading the CSV…</p> : null}

        {preview ? (
          <>
            {preview.issues.length ? (
              <div className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-[12.5px] text-warning">
                <div className="font-medium">{preview.issues.length} problem{preview.issues.length > 1 ? "s" : ""} found. Rows with problems are skipped.</div>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5">{preview.issues.slice(0, 12).map((i, k) => <li key={k}>Line {i.line}: {i.message}</li>)}</ul>
              </div>
            ) : null}

            {preview.rows.length ? (
              <div className="overflow-hidden rounded-2xl border border-border">
                <table className="w-full text-left text-[12.5px]">
                  <thead className="border-b border-border bg-panel text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr><th className="px-4 py-2.5 font-medium">Line</th><th className="px-3 font-medium">Title</th><th className="px-3 font-medium">Mode</th><th className="hidden px-3 font-medium md:table-cell">Lang · style</th><th className="px-3 font-medium">Length</th><th className="hidden px-3 font-medium md:table-cell">Scenes</th><th className="px-3 text-right font-medium">Estimate</th></tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.line} className="border-b border-border/70 align-top last:border-0">
                        <td className="px-4 py-2.5 font-mono text-muted-foreground">{r.line}</td>
                        <td className="max-w-[260px] px-3 py-2.5"><div className="line-clamp-1 font-medium">{r.title}</div>{r.warnings.map((w) => <div key={w} className="mt-0.5 text-[11px] text-warning">{w}</div>)}</td>
                        <td className="px-3 py-2.5">{r.mode}</td>
                        <td className="hidden px-3 py-2.5 text-muted-foreground md:table-cell">{r.language} · {r.style}</td>
                        <td className="px-3 py-2.5 tabular-nums">{r.durationSeconds}s</td>
                        <td className="hidden px-3 py-2.5 tabular-nums md:table-cell">{r.scenes}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{r.effectiveDemo ? "$0.00 demo" : formatUsd(r.estimateUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-panel text-[13px]"><tr><td colSpan={6} className="px-4 py-3 font-medium">Batch total <span className="font-normal text-muted-foreground">· estimated, not billed</span></td><td className="px-3 py-3 text-right font-semibold tabular-nums">{allDemo ? "$0.00" : formatUsd(preview.totals.estimateUsd)}</td></tr></tfoot>
                </table>
              </div>
            ) : null}

            {preview.rows.length ? (
              <section className="space-y-4" aria-label="Confirm languages and voices">
                <h2 className="text-[14px] font-semibold">Confirm language and voice <span className="font-normal text-warning">· required for every group</span></h2>
                {groups.map(([lang, g]) => (
                  <div key={lang} className="panel space-y-3 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="text-[14px] font-medium">{lang === "tr" ? "Türkçe" : "English"} · {g.count} video{g.count > 1 ? "s" : ""}</div>
                      <label className="flex items-center gap-2.5 text-[12.5px]"><Switch checked={Boolean(langOk[lang])} onCheckedChange={(v) => setLangOk((s) => ({ ...s, [lang]: v }))} aria-label={`Confirm ${lang === "tr" ? "Türkçe" : "English"} content`} /> Yes, these videos are in {lang === "tr" ? "Türkçe" : "English"}</label>
                    </div>
                    {g.needsVoice === 0 ? <p className="text-[12.5px] text-muted-foreground">Every row sets its own voice_id.</p> : langOk[lang] ? (
                      <VoicePicker language={lang} demo={demo} voiceId={voice[lang]?.id ?? ""} confirmed={Boolean(voice[lang]?.ok)} onSelect={(id, label) => setVoice((s) => ({ ...s, [lang]: { id, label, ok: false } }))} onConfirm={(ok) => setVoice((s) => ({ ...s, [lang]: { id: s[lang]?.id ?? "", label: s[lang]?.label ?? "", ok } }))} />
                    ) : <p className="text-[12.5px] text-muted-foreground">Confirm the language to choose a voice for these {g.needsVoice} video{g.needsVoice > 1 ? "s" : ""}.</p>}
                  </div>
                ))}
                {!confirmedAll ? <p className="text-[12px] text-warning">Start is locked until every group has its language confirmed and a voice chosen and confirmed.</p> : null}
                {!allDemo ? (
                  <div className="panel space-y-3 p-5">
                    <h3 className="text-[14px] font-semibold">Illustration model <span className="font-normal text-warning">· required, applies to every video</span></h3>
                    <ImageModelPicker
                      value={imageModel}
                      confirmed={imageModel !== ""}
                      suggestedId={preview.imageModel ?? ""}
                      scenes={Math.max(1, Math.round(preview.rows.reduce((a, r) => a + r.scenes, 0) / Math.max(1, preview.rows.length)))}
                      fallbackUsd={preview.imageUsd ?? 0.05}
                      onChoose={setImageModel}
                    />
                    {imageModel === "" ? <p className="text-[12px] text-warning">Start is locked until a model is chosen. The estimate above uses your Settings default until then.</p> : null}
                  </div>
                ) : null}
              </section>
            ) : null}

            {preview.rows.length ? (
              <div className="panel grid gap-5 p-5 md:grid-cols-4">
                <Field label="Batch name" htmlFor="bname"><Input id="bname" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. October history series" className="h-9" /></Field>
                <Field label="Videos at once" htmlFor="par" hint="Limited by your machine."><Input id="par" type="number" min={1} max={4} value={maxParallel} onChange={(e) => setMaxParallel(Number(e.target.value))} className="h-9" /></Field>
                <Field label="Maximum spend, whole batch (USD)" htmlFor="cap" hint={allDemo ? "DEMO batch: nothing is billed." : `Ceiling in Settings: ${formatUsd(preview.ceilingUsd)}.`}>
                  <Input id="cap" inputMode="decimal" disabled={allDemo} value={allDemo ? "0.00" : maxUsd} onChange={(e) => { touched.current = true; setMaxUsd(e.target.value); }} className="h-9 tabular-nums" aria-invalid={Boolean(lowCap || highCap)} />
                </Field>
                <div className="flex items-start gap-3 pt-6">
                  <Switch checked={demo} onCheckedChange={(v) => { touched.current = true; setDemo(v); }} aria-label="DEMO mode" />
                  <div className="text-[12.5px]"><div className="font-medium">DEMO mode</div><div className="text-muted-foreground">Local voice and placeholder art. No paid calls.</div></div>
                </div>
                {lowCap ? <ErrorNote className="md:col-span-4">Maximum must be at least the estimate ({formatUsd(preview.totals.estimateUsd)}).</ErrorNote> : null}
                {highCap ? <ErrorNote className="md:col-span-4">That is above the batch ceiling of {formatUsd(preview.ceilingUsd)}. Raise it in Settings first.</ErrorNote> : null}
                {!allDemo && (!preview.keys.fal || !preview.keys.elevenlabs) ? <Note tone="warn" className="md:col-span-4">Live rows need FAL_KEY and ELEVENLABS_API_KEY in .env. Rows that cannot start are listed on the batch page; nothing is billed for them.</Note> : null}
                <div className="flex items-center justify-end gap-3 md:col-span-4">
                  <span className="text-[12px] text-muted-foreground">{preview.rows.length} video{preview.rows.length > 1 ? "s" : ""}</span>
                  <Button onClick={start} disabled={!canStart}>{busy === "start" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Play data-icon="inline-start" />} {busy === "start" ? "Preparing the batch…" : "Start batch"}</Button>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
