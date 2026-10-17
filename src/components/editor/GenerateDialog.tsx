"use client";

import { useEffect, useState } from "react";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ErrorNote, Field, Note } from "@/components/common/ui";
import { api } from "@/components/common/api";
import { LanguageConfirm, VoicePicker } from "@/components/common/Confirmations";
import type { Bundle } from "@/components/common/types";
import { formatUsd } from "@/shared/format";
import type { Language } from "@/shared/types";

export function GenerateDialog({ bundle, open, onClose, onConfirm, onBundle }: { bundle: Bundle; open: boolean; onClose: () => void; onConfirm: (maxSpendCents: number | null) => Promise<void>; onBundle: (b: Bundle) => void }) {
  const plan = bundle.plan;
  const demo = bundle.project.demo;
  const [usd, setUsd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useState<Language>(bundle.project.language);
  const [langOk, setLangOk] = useState(false);
  const [voiceId, setVoiceId] = useState("");
  const [voiceLabel, setVoiceLabel] = useState("");
  const [voiceOk, setVoiceOk] = useState(false);

  useEffect(() => {
    if (open) {
      setLang(bundle.project.language);
      setLangOk(false);
      setVoiceId("");
      setVoiceLabel("");
      setVoiceOk(false);
    }
  }, [open, bundle.project.language]);

  useEffect(() => {
    if (open && plan) {
      setUsd(demo ? "0" : ((bundle.project.options.maxSpendCents ?? plan.suggestedMaxSpendCents) / 100).toFixed(2));
      setError(null);
    }
  }, [open, plan, demo, bundle.project.options.maxSpendCents]);

  if (!plan) return null;
  const cents = Math.round(Number(usd) * 100);
  const estimateCents = Math.ceil(plan.estimate.totalUsd * 100 - 1e-9);
  const low = !demo && (!Number.isFinite(cents) || cents < estimateCents);
  const high = !demo && cents > plan.ceilingCents;
  const blocked = plan.blockers.length > 0 || plan.missingKeys.length > 0;
  const needLang = plan.needsConfirmation.language;
  const needVoice = plan.needsConfirmation.voice;
  const needsConfirm = needLang || needVoice;
  const confirmReady = (!needLang || langOk) && (!needVoice || voiceOk);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const b = await api<Bundle>(`/api/projects/${bundle.project.id}`, {
        method: "PATCH",
        json: {
          language: lang,
          options: { voiceId: needVoice ? voiceId : bundle.project.options.voiceId, voiceLabel: needVoice ? voiceLabel : bundle.project.options.voiceLabel, languageConfirmed: true, voiceConfirmed: needVoice ? true : bundle.project.options.voiceConfirmed },
        },
      });
      onBundle(b);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function go() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(demo ? 0 : cents);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{demo ? "Generate in DEMO mode" : "Approve generation and spend"}</DialogTitle>
          <DialogDescription>{demo ? "Local voice and procedural placeholder art. No paid API calls are made." : "Nothing is billed until you confirm. The job stops before any provider call that would pass your maximum."}</DialogDescription>
        </DialogHeader>

        {needsConfirm ? (
          <div className="space-y-4 rounded-xl border border-warning/40 bg-warning/5 p-4" aria-label="Confirm language and voice">
            <p className="text-[13px] font-medium text-warning">Before anything is generated, confirm {[needLang && "the content language", needVoice && "the narration voice"].filter(Boolean).join(" and ")}.</p>
            {needLang ? <LanguageConfirm value={lang} confirmed={langOk} onConfirm={(l) => { setLang(l); setLangOk(true); setVoiceId(""); setVoiceLabel(""); setVoiceOk(false); }} sampleText={bundle.project.scriptText} /> : null}
            {needVoice && (langOk || !needLang) ? (
              <VoicePicker language={lang} demo={bundle.project.demo} voiceId={voiceId} confirmed={voiceOk} onSelect={(id, label) => { setVoiceId(id); setVoiceLabel(label); setVoiceOk(false); }} onConfirm={setVoiceOk} />
            ) : null}
            <Button onClick={confirm} disabled={!confirmReady || busy}>{busy ? "Saving…" : "Confirm and continue"}</Button>
          </div>
        ) : null}

        {!demo && !needsConfirm ? (
          <div className="rounded-xl border border-border bg-background p-4">
            <div className="flex items-baseline justify-between"><span className="eyebrow">Estimated cost</span><span className="eyebrow">estimated · not billed</span></div>
            {plan.estimate.lines.length ? (
              <ul className="mt-2 divide-y divide-border/70 text-[13px]">
                {plan.estimate.lines.map((l) => (
                  <li key={l.id} className="flex items-center justify-between py-1.5"><span>{l.label}<span className="text-muted-foreground"> · {l.units} {l.unit}</span></span><span className="tabular-nums">{formatUsd(l.totalUsd)}</span></li>
                ))}
              </ul>
            ) : <p className="mt-2 text-[13px] text-muted-foreground">Everything needed already exists. Only the render will run.</p>}
            <div className="mt-2 flex items-center justify-between border-t border-border pt-2 text-[14px] font-semibold"><span>Total (estimate)</span><span className="tabular-nums">{formatUsd(plan.estimate.totalUsd)}</span></div>
            <p className="mt-2 text-[11.5px] leading-snug text-muted-foreground">{plan.estimate.note}</p>
          </div>
        ) : null}

        {!demo && !needsConfirm ? (
          <Field label="Maximum spend for this run (USD)" htmlFor="maxspend" hint={`Per-video ceiling in Settings: ${formatUsd(plan.ceilingCents / 100)}. Suggested: ${formatUsd(plan.suggestedMaxSpendCents / 100)} (estimate + 30% for retries).`}>
            <Input id="maxspend" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} className="h-10 text-[15px] tabular-nums" aria-invalid={low || high} />
          </Field>
        ) : null}
        {low ? <ErrorNote>Maximum spend must be at least the estimate ({formatUsd(estimateCents / 100)}).</ErrorNote> : null}
        {high ? <ErrorNote>That is above your per-video ceiling of {formatUsd(plan.ceilingCents / 100)}. Raise it in Settings first.</ErrorNote> : null}
        {plan.missingKeys.length ? <ErrorNote>Missing credentials: <span className="font-mono">{plan.missingKeys.join(", ")}</span>. Add them to .env and restart, or switch the project to DEMO mode.</ErrorNote> : null}
        {plan.blockers.filter((b) => !(needsConfirm && /^(Confirm the content language|Choose and confirm the narration voice)/.test(b))).map((b) => <ErrorNote key={b}>{b}</ErrorNote>)}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {!bundle.worker.alive ? <Note tone="warn">The background worker is offline, so this will wait in the queue. Open Frameflow with the desktop icon or run <span className="font-mono">npm run dev</span>.</Note> : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Not yet</Button>
          <Button onClick={go} disabled={busy || blocked || low || high || needsConfirm}>{busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Play data-icon="inline-start" />} {busy ? "Starting…" : "Approve & generate"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RegenerateDialog({ bundle, sceneId, onClose, onConfirm }: { bundle: Bundle; sceneId: string | null; onClose: () => void; onConfirm: (id: string, maxSpendCents: number | null) => Promise<void> }) {
  const scene = bundle.scenes.find((s) => s.id === sceneId);
  const demo = bundle.project.demo;
  const price = bundle.settings.imageUsd;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setErr(null), [sceneId]);
  const cap = Math.max(10, Math.ceil(price * 150));
  return (
    <Dialog open={Boolean(scene)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Regenerate scene {scene ? scene.idx + 1 : ""}?</DialogTitle>
          <DialogDescription>Only this scene’s illustration is replaced with a new variation. Every other scene keeps its image. The final video will need a re-render afterwards.</DialogDescription>
        </DialogHeader>
        <div className="rounded-xl border border-border bg-background p-3 text-[13px]">
          {demo ? "DEMO mode: free, generated locally." : <>Estimated cost <b className="tabular-nums">{formatUsd(price)}</b> <span className="text-muted-foreground">(estimate for {bundle.settings.imageModel}). Spend is capped at {formatUsd(cap / 100)} for this run.</span></>}
        </div>
        {err ? <ErrorNote>{err}</ErrorNote> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy} onClick={async () => { setBusy(true); setErr(null); try { await onConfirm(scene!.id, demo ? 0 : cap); onClose(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } }}>{busy ? "Starting…" : "Regenerate"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
