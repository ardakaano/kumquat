"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, FolderOutput, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, useApi } from "@/components/common/api";
import { Bar } from "@/components/common/Bar";
import { DemoBadge, ErrorNote, PageHeader, Spinner, StatusChip } from "@/components/common/ui";
import type { getBatchDetail } from "@/lib/batch";
import { formatUsd } from "@/shared/format";
import { cn } from "@/lib/utils";

type Detail = ReturnType<typeof getBatchDetail>;

const STATE_LABEL = { complete: "Complete", running: "Running", queued: "Queued", failed: "Needs attention", needs_review: "Needs your approval" } as const;
const STATE_TONE = { complete: "text-success", running: "text-lilac", queued: "text-muted-foreground", failed: "text-destructive", needs_review: "text-warning" } as const;

export function BatchView({ id }: { id: string }) {
  const { data, error, setData } = useApi<Detail>(`/api/batches/${id}`, { interval: (d) => (d && (d.counts.running || d.counts.queued) ? 1500 : 6000) });
  const [busy, setBusy] = useState<string | null>(null);
  const [exported, setExported] = useState<string | null>(null);

  if (error && !data) return <div className="p-8"><ErrorNote>{error}</ErrorNote></div>;
  if (!data) return <div className="flex items-center gap-2 p-10 text-sm text-muted-foreground"><Spinner /> Loading batch…</div>;
  const { batch, projects, counts } = data;
  const act = async (action: "retry_failed" | "cancel" | "export") => {
    setBusy(action);
    try {
      const out = await api<{ detail: Detail; retried?: { ok: boolean; message: string }[]; export?: { dir: string; exported: number; total: number } }>(`/api/batches/${id}/actions`, { method: "POST", json: { action } });
      setData(out.detail);
      if (out.export) {
        setExported(out.export.dir);
        toast.success(`Exported ${out.export.exported} of ${out.export.total} videos`);
      }
      if (out.retried) toast.message(`${out.retried.filter((r) => r.ok).length} re-queued, ${out.retried.filter((r) => !r.ok).length} could not restart`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 lg:px-10 lg:py-10">
      <Link href="/projects" className="mb-4 inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Projects</Link>
      <PageHeader
        eyebrow="Batch"
        title={batch.name}
        description={`${counts.total} videos · up to ${batch.maxParallel} at once · ${batch.maxSpendCents ? `ceiling ${formatUsd(batch.maxSpendCents / 100)}` : "DEMO, nothing billed"}`}
        actions={
          <>
            <Button variant="outline" onClick={() => act("cancel")} disabled={busy !== null || !(counts.running || counts.queued)}><Square data-icon="inline-start" /> Cancel running</Button>
            <Button variant="outline" onClick={() => act("retry_failed")} disabled={busy !== null || !counts.failed}><RotateCcw data-icon="inline-start" /> Retry failed ({counts.failed})</Button>
            <Button onClick={() => act("export")} disabled={busy !== null || !counts.complete}><FolderOutput data-icon="inline-start" /> Export folder</Button>
          </>
        }
      />
      {exported ? <p className="mt-4 rounded-xl border border-success/30 bg-success/10 px-4 py-2.5 text-[12.5px] text-success">Exported to <span className="font-mono">{exported}</span> (videos, SRT, narration, manifests, summary.csv).</p> : null}

      <div className="mt-6 grid gap-3 sm:grid-cols-5">
        {([["Complete", counts.complete], ["Running", counts.running], ["Queued", counts.queued], ["Needs attention", counts.failed], ["Needs approval", counts.needsReview]] as const).map(([l, n]) => (
          <div key={l} className="rounded-xl border border-border bg-panel px-4 py-3"><div className="eyebrow">{l}</div><div className="mt-1 text-[22px] font-semibold tabular-nums">{n}</div></div>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-4">
        <Bar value={data.progress} tone={counts.failed ? "warning" : "primary"} label="Batch progress" />
        <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">{Math.round(data.progress * 100)}% · estimated {formatUsd(data.totals.estimateUsd)} · actual {formatUsd(data.totals.actualUsd)}</span>
      </div>

      <div className="mt-6 overflow-hidden rounded-2xl border border-border">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-border bg-panel text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-4 py-2.5 font-medium">Video</th><th className="px-3 font-medium">State</th><th className="hidden w-48 px-3 font-medium md:table-cell">Progress</th><th className="hidden px-3 font-medium lg:table-cell">Cost</th></tr></thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id} className="border-b border-border/70 align-top last:border-0">
                <td className="px-4 py-3"><Link href={`/projects/${p.id}`} className="flex items-center gap-2 font-medium hover:text-lilac"><span className="line-clamp-1">{p.title}</span>{p.demo ? <DemoBadge /> : null}</Link>{p.error ? <div className="mt-1 line-clamp-2 max-w-md text-[11.5px] text-destructive">{p.error}</div> : null}</td>
                <td className="px-3 py-3"><div className={cn("text-[12.5px] font-medium", STATE_TONE[p.state])}>{STATE_LABEL[p.state]}</div><div className="mt-1"><StatusChip status={p.status} /></div></td>
                <td className="hidden px-3 py-3 md:table-cell"><Bar value={p.progress} tone={p.state === "failed" ? "warning" : p.state === "complete" ? "success" : "primary"} label={`${p.title} progress`} /><div className="mt-1.5 truncate text-[11px] capitalize text-muted-foreground">{p.step ?? p.message ?? ""}</div></td>
                <td className="hidden px-3 py-3 tabular-nums text-muted-foreground lg:table-cell">{p.demo ? "$0.00" : p.actualCostUsd != null ? formatUsd(p.actualCostUsd) : p.estimateUsd != null ? `≈ ${formatUsd(p.estimateUsd)}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.worker.alive && (counts.queued > 0) ? <p className="mt-4 text-[12.5px] text-warning">The background worker is offline, so queued videos are waiting. Open Frameflow with the desktop icon or run npm run dev.</p> : null}
    </div>
  );
}
