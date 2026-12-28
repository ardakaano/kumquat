"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ArrowRight, ChevronRight, ExternalLink, Loader2, Sparkles, Trash2, TrendingUp } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api, useApi } from "@/components/common/api";
import { ErrorNote, Field, NativeSelect, Note, PageHeader, Spinner } from "@/components/common/ui";
import { cn } from "@/lib/utils";
import { STYLE_PRESETS } from "@/shared/styles";
import {
  TREND_INDUSTRY_LABELS,
  TREND_REGION_LABELS,
  formatUsdPrecise,
  type TrendIndustry,
  type TrendRegion,
  type TrendReport,
  type TrendReportSummary,
  type TrendSource,
  type VideoIdea,
} from "@/shared/trends";

interface TrendsPayload {
  treg: { configured: boolean; affiliateUrl: string };
  llm: { ready: boolean; provider: string; model: string; keyName: string; hint?: string };
  defaults: { language: "tr" | "en"; style: string; format: "9:16" | "16:9"; targetSeconds: number; captionStyle: string };
  regions: { value: TrendRegion; label: string }[];
  industries: { value: TrendIndustry; label: string }[];
  estimates: { withVideosUsd: number; withoutVideosUsd: number };
  reports: TrendReportSummary[];
}

function compact(n: number | null): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

function dateLabel(ts: number): string {
  return new Date(ts).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function SourceShell({ title, source, children }: { title: string; source: TrendSource<unknown>; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-background p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold tracking-tight">{title}</h3>
        <span className="text-[11px] tabular-nums text-muted-foreground">{source.skipped ? "not requested" : formatUsdPrecise(source.costUsd)}</span>
      </div>
      <div className="mt-3">
        {source.skipped ? (
          <p className="text-[12px] text-muted-foreground">This source was not requested for this run.</p>
        ) : !source.ok ? (
          <p className="text-[12px] leading-relaxed text-destructive">{source.error ?? "This source failed."}</p>
        ) : source.items.length === 0 ? (
          <p className="text-[12px] text-muted-foreground">No rows returned.</p>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

function Signals({ report }: { report: TrendReport }) {
  const { searches, hashtags, sounds, videos } = report.sources;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <SourceShell title="Trending searches" source={searches}>
        <div className="flex flex-wrap gap-1.5">
          {searches.items.slice(0, 14).map((s) => (
            <span key={s.term} className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[11.5px] text-foreground/90">{s.term}</span>
          ))}
        </div>
      </SourceShell>

      <SourceShell title="Trending hashtags" source={hashtags}>
        <ul className="space-y-2">
          {hashtags.items.map((h) => (
            <li key={h.hashtag} className="flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="min-w-0 truncate font-medium text-lilac">#{h.hashtag}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{compact(h.posts)} posts · {compact(h.views)} views</span>
            </li>
          ))}
        </ul>
      </SourceShell>

      <SourceShell title="Viral sounds (TikTok chart)" source={sounds}>
        <ul className="space-y-2">
          {sounds.items.slice(0, 8).map((s) => (
            <li key={`${s.rank}-${s.title}`} className="flex items-baseline gap-2 text-[12.5px]">
              <span className="w-4 shrink-0 font-mono text-[11px] text-muted-foreground">{s.rank}</span>
              <span className="min-w-0 flex-1 truncate"><span className="font-medium">{s.title}</span>{s.artist ? <span className="text-muted-foreground"> — {s.artist}</span> : null}</span>
              {s.uses != null ? <span className="shrink-0 tabular-nums text-muted-foreground">{compact(s.uses)} videos</span> : null}
            </li>
          ))}
        </ul>
      </SourceShell>

      <SourceShell title="Niche videos for this query" source={videos}>
        <ul className="space-y-2.5">
          {videos.items.slice(0, 6).map((v, i) => (
            <li key={`${i}-${v.title}`} className="text-[12.5px] leading-snug">
              <div className="font-medium text-foreground/90">
                {v.url ? <a href={v.url} target="_blank" rel="noreferrer" className="hover:text-lilac hover:underline">{v.title}</a> : v.title}
              </div>
              <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                {[v.author, v.views != null ? `${compact(v.views)} views` : null, v.likes != null ? `${compact(v.likes)} likes` : null].filter(Boolean).join(" · ")}
              </div>
            </li>
          ))}
        </ul>
      </SourceShell>
    </div>
  );
}

function IdeaCard({ idea, index, disabled, creating, onCreate }: { idea: VideoIdea; index: number; disabled: boolean; creating: boolean; onCreate: () => void }) {
  const styleName = STYLE_PRESETS[idea.styleId]?.name ?? idea.styleId;
  return (
    <article className="panel p-5 lg:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-primary/40 bg-primary/10 font-mono text-[12px] text-lilac">{index + 1}</span>
          <div className="min-w-0">
            <h3 className="text-[17px] font-semibold leading-snug tracking-tight">{idea.title}</h3>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground">{idea.format}</span>
              <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground">Style · {styleName}</span>
              {idea.sound ? <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground">♪ {idea.sound}</span> : null}
            </div>
          </div>
        </div>
        <Button onClick={onCreate} disabled={disabled} className="shrink-0">
          {creating ? <Loader2 className="size-4 animate-spin" data-icon="inline-start" /> : <ArrowRight data-icon="inline-end" />}
          {creating ? "Creating…" : "Create draft project"}
        </Button>
      </div>

      <blockquote className="mt-4 border-l-2 border-primary/60 bg-primary/5 px-4 py-2.5 text-[13.5px] leading-relaxed text-foreground">
        <span className="mr-1.5 font-mono text-[10.5px] uppercase tracking-wider text-lilac">hook</span>
        {idea.hook}
      </blockquote>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-4">
          <div>
            <div className="eyebrow mb-1">Why now</div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">{idea.whyNow}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><div className="eyebrow mb-1">Topic</div><p className="text-[12.5px] leading-relaxed">{idea.topic}</p></div>
            <div><div className="eyebrow mb-1">Angle</div><p className="text-[12.5px] leading-relaxed">{idea.angle}</p></div>
            <div><div className="eyebrow mb-1">Audience</div><p className="text-[12.5px] leading-relaxed">{idea.audience}</p></div>
            <div><div className="eyebrow mb-1">Style & captions</div><p className="text-[12.5px] leading-relaxed">{idea.styleNote} {idea.captionNote}</p></div>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-background p-4">
          <div className="eyebrow mb-2">Outline</div>
          <ol className="space-y-2">
            {idea.outline.map((beat, i) => (
              <li key={i} className="flex gap-2 text-[12px] leading-snug">
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{i + 1}.</span>
                <span>{beat}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        {idea.hashtags.map((h) => <span key={h} className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">#{h}</span>)}
        <span className="ml-auto text-[12px] text-muted-foreground">Close: <span className="text-foreground/80">{idea.callToAction}</span></span>
      </div>
    </article>
  );
}

function summaryOf(r: TrendReport): TrendReportSummary {
  return {
    id: r.id,
    createdAt: r.createdAt,
    query: r.query,
    region: r.region,
    industry: r.industry,
    language: r.language,
    ideaCount: r.ideas.length,
    warningCount: r.warnings.length,
    totalUsd: r.costs.totalUsd,
    model: r.model.label,
  };
}

function ReportView({ report, creating, onCreate }: { report: TrendReport; creating: number | null; onCreate: (idea: VideoIdea, index: number) => void }) {
  return (
    <div className="space-y-6">
      {report.warnings.length ? (
        <Note tone="warn">
          <ul className="list-disc space-y-0.5 pl-4">
            {report.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </Note>
      ) : null}

      <Signals report={report} />

      {report.ideas.length ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="display text-[24px] leading-tight">Video ideas <span className="font-sans text-[13px] font-normal text-muted-foreground">· {report.ideas.length} from {report.model.providerLabel} ({report.model.label})</span></h3>
              <p className="mt-1 text-[12.5px] text-muted-foreground">Grounded in the signals above. Check facts and tone before producing; “Create draft project” opens a Topic-to-Video draft with these fields filled in.</p>
            </div>
            <Sparkles className="size-5 text-lilac" aria-hidden />
          </div>
          {report.ideas.map((idea, i) => (
            <IdeaCard key={`${i}-${idea.title}`} idea={idea} index={i} disabled={creating !== null} creating={creating === i} onCreate={() => onCreate(idea, i)} />
          ))}
        </section>
      ) : (
        <Note tone="warn">No ideas were generated for this report. The trend signals above were still collected; check the warning and try again.</Note>
      )}

      <details className="rounded-xl border border-border bg-background p-3 text-[12px] text-muted-foreground">
        <summary className="cursor-pointer">Cost breakdown ({report.costs.calls.length} treg calls)</summary>
        <ul className="mt-2 space-y-1">
          {report.costs.calls.map((c, i) => (
            <li key={`${c.tool}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2">
              <span>{c.label} <span className="font-mono text-[10.5px] text-muted-foreground/70">{c.tool}</span></span>
              <span className={cn("tabular-nums", !c.ok && "text-warning")}>{c.ok ? formatUsdPrecise(c.costUsd) : `failed${c.costUsd ? ` · ${formatUsdPrecise(c.costUsd)}` : ""}`}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px]">treg amounts come from X-Treg-Cost-Micro response headers (actual). Model amount is estimated from token usage and the prices in Settings.</p>
      </details>
    </div>
  );
}

export function TrendsView() {
  const { data, error, loading } = useApi<TrendsPayload>("/api/trends");
  if (error && !data) return <div className="p-8"><ErrorNote>Could not load Trend Radar: {error}</ErrorNote></div>;
  if (loading || !data) return <div className="flex items-center gap-2 p-10 text-sm text-muted-foreground"><Spinner /> Loading Trend Radar…</div>;
  return <TrendsPage data={data} />;
}

function TrendsPage({ data }: { data: TrendsPayload }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<TrendRegion>("TR");
  const [industry, setIndustry] = useState<TrendIndustry>("");
  const [includeVideos, setIncludeVideos] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [reports, setReports] = useState<TrendReportSummary[]>(data.reports);
  const [report, setReport] = useState<TrendReport | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [creating, setCreating] = useState<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<TrendReportSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const ready = data.treg.configured && data.llm.ready;
  const estimateUsd = includeVideos ? data.estimates.withVideosUsd : data.estimates.withoutVideosUsd;

  async function confirmDelete() {
    const target = pendingDelete;
    if (!target || deleting) return;
    setDeleting(true);
    try {
      const out = await api<{ reports: TrendReportSummary[] }>(`/api/trends/reports/${encodeURIComponent(target.id)}`, { method: "DELETE" });
      setReports(out.reports);
      if (report?.id === target.id) setReport(null);
      setPendingDelete(null);
      toast.success("Report deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the report.");
    } finally {
      setDeleting(false);
    }
  }

  async function openReport(id: string) {
    if (openingId) return;
    if (report?.id === id) {
      setReport(null);
      return;
    }
    setOpeningId(id);
    try {
      const out = await api<{ report: TrendReport }>(`/api/trends/reports/${encodeURIComponent(id)}`);
      setReport(out.report);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open that report.");
    } finally {
      setOpeningId(null);
    }
  }

  async function research(e: FormEvent) {
    e.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      const out = await api<{ report: TrendReport }>("/api/trends/research", { method: "POST", json: { query: query.trim(), region, industry, includeVideos } });
      setReport(out.report);
      setReports((prev) => [summaryOf(out.report), ...prev.filter((r) => r.id !== out.report.id)].slice(0, 30));
      if (out.report.ideas.length) toast.success(`${out.report.ideas.length} video ideas ready`);
      else toast.warning("Trends were collected, but idea generation failed. See the warnings in the report.");
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Trend research failed.");
    } finally {
      setBusy(false);
    }
  }

  async function createDraft(idea: VideoIdea, index: number) {
    if (creating !== null) return;
    setCreating(index);
    try {
      const out = await api<{ project: { id: string } }>("/api/projects", {
        method: "POST",
        json: {
          mode: "topic",
          title: idea.title.slice(0, 100),
          language: data.defaults.language,
          style: idea.styleId,
          format: data.defaults.format,
          targetSeconds: data.defaults.targetSeconds,
          demo: false,
          keepScript: false,
          source: { topic: idea.topic, angle: idea.angle, audience: idea.audience, research: false },
        },
      });
      toast.success("Draft project created. Confirm voice and illustration model to continue.");
      router.push(`/new?project=${out.project.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create the draft project.");
      setCreating(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1100px] px-6 py-8 lg:px-10 lg:py-10">
      <PageHeader
        eyebrow="Research"
        title="Trend Radar"
        description="See what is moving on TikTok right now, then turn those signals into concrete Kumquat video ideas. Bring your own treg.to token: treg injects provider credentials server-side and every call is cost-capped."
      />

      <div className="mt-8 space-y-6">
        {!data.treg.configured ? (
          <section className="panel p-5 lg:p-6">
            <h2 className="text-[15px] font-semibold tracking-tight">Connect treg.to — bring your own token</h2>
            <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-muted-foreground">
              Trend Radar talks to TikTok data providers through <a href={data.treg.affiliateUrl} target="_blank" rel="noreferrer" className="text-lilac underline-offset-4 hover:underline">treg.to</a> using <b className="text-foreground/90">your own treg token</b>. Kumquat never sees a TikTok provider key and never ships one.
            </p>
            <ol className="mt-4 space-y-2 text-[12.5px] leading-relaxed text-muted-foreground">
              <li><b className="text-foreground/90">1.</b> Create a treg account through <a href={data.treg.affiliateUrl} target="_blank" rel="noreferrer" className="text-lilac underline-offset-4 hover:underline">go.treg.to/arda</a> <span className="text-[11px]">(affiliate link)</span>.</li>
              <li><b className="text-foreground/90">2.</b> Create a token for Kumquat: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11.5px] text-foreground/90">treg org agent-new kumquat</code> — or copy a team token from the treg dashboard.</li>
              <li><b className="text-foreground/90">3.</b> Paste it into <Link href="/settings" className="text-lilac underline-offset-4 hover:underline">Settings → API keys → TREG_TOKEN</Link> and press <b className="text-foreground/90">Test (free)</b>.</li>
            </ol>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <a href={data.treg.affiliateUrl} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm" })}>
                Get a treg token <ExternalLink className="size-3.5" />
              </a>
              <Link href="/settings" className={buttonVariants({ variant: "outline", size: "sm" })}>Open Settings → API keys</Link>
            </div>
            <p className="mt-4 text-[11.5px] leading-relaxed text-muted-foreground">
              treg calls use your treg balance (fractions of a cent per lookup) or, if you connect your own TikHub / AnyAPI / ScrapeCreators keys inside treg (<code className="font-mono">treg connections connect</code>), your own provider account with no per-call treg charge.
            </p>
          </section>
        ) : !data.llm.ready ? (
          <Note tone="warn">
            Trend signals can be fetched, but turning them into ideas needs a ready writing provider. {data.llm.hint ?? `Add ${data.llm.keyName} (or switch provider)`} in <Link href="/settings" className="underline underline-offset-4">Settings</Link>.
          </Note>
        ) : null}

        <section className="panel p-5 lg:p-6">
          <form onSubmit={research} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Niche or topic" htmlFor="trend-query" className="sm:col-span-2">
                <Input id="trend-query" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. Ottoman history, personal finance, coffee rituals" maxLength={120} className="h-9" />
              </Field>
              <Field label="Market" htmlFor="trend-region">
                <NativeSelect id="trend-region" value={region} onChange={(e) => setRegion(e.target.value as TrendRegion)}>
                  {data.regions.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Industry (optional)" htmlFor="trend-industry">
                <NativeSelect id="trend-industry" value={industry} onChange={(e) => setIndustry(e.target.value as TrendIndustry)}>
                  {data.industries.map((i) => <option key={i.value} value={i.value}>{i.label}</option>)}
                </NativeSelect>
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2.5 text-[12.5px]">
                <Switch checked={includeVideos} onCheckedChange={setIncludeVideos} aria-label="Search TikTok videos for this niche" />
                <span>Search TikTok videos for this niche <span className="text-muted-foreground">(costs by the hit, capped at {formatUsdPrecise(data.estimates.withVideosUsd - data.estimates.withoutVideosUsd)})</span></span>
              </label>
              <span className="text-[11.5px] text-muted-foreground">Data cost: <b className="text-foreground/80">{includeVideos ? "up to " : "≈ "}{formatUsdPrecise(includeVideos ? estimateUsd : data.estimates.withoutVideosUsd)}</b> treg + model tokens</span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={!ready || busy || query.trim().length < 2}>
                {busy ? <Loader2 className="size-4 animate-spin" data-icon="inline-start" /> : <TrendingUp className="size-4" data-icon="inline-start" />}
                {busy ? "Researching TikTok trends…" : "Research trends & suggest ideas"}
              </Button>
              <span className="text-[11.5px] text-muted-foreground">
                {data.treg.configured ? "treg token ready" : "treg token missing"} · ideas by {data.llm.provider} ({data.llm.model})
              </span>
            </div>
            {failure ? <ErrorNote>{failure}</ErrorNote> : null}
          </form>
        </section>

        <section className="panel p-5 lg:p-6" aria-labelledby="trend-history-title">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="trend-history-title" className="text-[15px] font-semibold tracking-tight">Report history</h2>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">Saved on this computer. Pick a report to open it; nothing is pinned to the page.</p>
            </div>
            <span className="text-[11.5px] text-muted-foreground">{reports.length} saved</span>
          </div>

          {reports.length ? (
            <ul className="-mx-2 mt-3 divide-y divide-border">
              {reports.map((r, i) => {
                const active = report?.id === r.id;
                return (
                  <li key={r.id} className={cn("group flex items-center gap-1 rounded-lg pr-1 transition-colors hover:bg-muted/50", active && "bg-primary/5")}>
                    <button
                      type="button"
                      onClick={() => void openReport(r.id)}
                      aria-current={active ? "true" : undefined}
                      className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[13.5px] font-medium text-foreground">{r.query}</span>
                          {i === 0 ? <span className="shrink-0 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-lilac">Latest</span> : null}
                        </span>
                        <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                          {dateLabel(r.createdAt)} · {TREND_REGION_LABELS[r.region] ?? r.region}{r.industry ? ` · ${TREND_INDUSTRY_LABELS[r.industry] ?? r.industry}` : ""} · {r.model}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                        {r.warningCount ? <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-warning">{r.warningCount} warning{r.warningCount === 1 ? "" : "s"}</span> : null}
                        <span className="rounded-full border border-border bg-background px-2 py-0.5">{r.ideaCount} idea{r.ideaCount === 1 ? "" : "s"}</span>
                        <span className="rounded-full border border-border bg-background px-2 py-0.5 tabular-nums">{formatUsdPrecise(r.totalUsd)}</span>
                        {openingId === r.id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ChevronRight className="size-4 opacity-40 transition-opacity group-hover:opacity-100" aria-hidden />}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(r)}
                      aria-label={`Delete report “${r.query}”`}
                      title="Delete report"
                      className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground opacity-60 transition-colors hover:bg-destructive/10 hover:text-destructive hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-4 text-[12.5px] text-muted-foreground">No report yet. Enter a niche above and press <b className="text-foreground/80">Research trends & suggest ideas</b>. Nothing is called until you click.</p>
          )}
        </section>
      </div>

      <Dialog
        open={report !== null}
        onOpenChange={(open) => {
          if (!open) setReport(null);
        }}
      >
        <DialogContent className="flex max-h-[90vh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[1040px]">
          {report ? (
            <>
              <div className="border-b border-border px-6 py-4 pr-14">
                <div className="eyebrow mb-1">Report · {dateLabel(report.createdAt)}</div>
                <DialogTitle className="font-sans text-[19px] font-semibold leading-snug tracking-tight">
                  “{report.query}” <span className="font-normal text-muted-foreground">· {TREND_REGION_LABELS[report.region] ?? report.region} · {TREND_INDUSTRY_LABELS[report.industry] ?? report.industry}</span>
                </DialogTitle>
                <DialogDescription className="sr-only">
                  Saved TikTok trend signals and video ideas for {report.query} ({dateLabel(report.createdAt)}).
                </DialogDescription>
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
                  <span className="rounded-full border border-border bg-background px-2.5 py-1">treg {formatUsdPrecise(report.costs.tregUsd)}</span>
                  <span className="rounded-full border border-border bg-background px-2.5 py-1">model {formatUsdPrecise(report.costs.llmUsd)}</span>
                  <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-lilac">total {formatUsdPrecise(report.costs.totalUsd)}</span>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5" aria-live="polite">
                <ReportView report={report} creating={creating} onCreate={(idea, i) => void createDraft(idea, i)} />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-6 py-3 text-[11.5px] text-muted-foreground">
                <span>“Create draft project” opens a Topic-to-Video draft from an idea.</span>
                <DialogClose render={<Button variant="outline" size="sm" />}>Close</DialogClose>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setPendingDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {pendingDelete ? (
            <>
              <DialogHeader>
                <DialogTitle>Delete this report?</DialogTitle>
                <DialogDescription>
                  “{pendingDelete.query}” ({dateLabel(pendingDelete.createdAt)}) will be removed from the local report history. Its signals and ideas cannot be recovered afterwards.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPendingDelete(null)} disabled={deleting}>Cancel</Button>
                <Button type="button" variant="destructive" onClick={() => void confirmDelete()} disabled={deleting}>
                  {deleting ? <Loader2 className="size-4 animate-spin" data-icon="inline-start" /> : <Trash2 className="size-4" data-icon="inline-start" />}
                  {deleting ? "Deleting…" : "Delete report"}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
