"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PlayerRef } from "@remotion/player";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Check, ChevronsLeft, ChevronsRight, Download, FolderArchive, Loader2, MoreHorizontal, Play, RotateCcw, Square, Trash2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api, useApi } from "@/components/common/api";
import { Bar } from "@/components/common/Bar";
import type { Bundle } from "@/components/common/types";
import { DemoBadge, ErrorNote, Spinner, StatusChip } from "@/components/common/ui";
import { RewriteDialog } from "@/components/wizard/RewriteDialog";
import { DetailsPane, type Ops } from "./DetailsPane";
import { GenerateDialog, RegenerateDialog } from "./GenerateDialog";
import { StoryboardPane } from "./StoryboardPane";
import { isRunning } from "@/shared/state";
import { registerStyles } from "@/shared/styles";
import { formatDuration } from "@/shared/format";
import type { Format, StepStatus } from "@/shared/types";
import { cn } from "@/lib/utils";

const PreviewPane = dynamic(() => import("./PreviewPane").then((m) => m.PreviewPane), {
  ssr: false,
  loading: () => <div className="grid flex-1 place-items-center"><Spinner /></div>,
});

const STAGE_TONE: Record<StepStatus, string> = {
  ready: "border-success/30 bg-success/10 text-success",
  stale: "border-warning/40 bg-warning/10 text-warning",
  running: "border-primary/50 bg-primary/15 text-lilac",
  failed: "border-destructive/40 bg-destructive/10 text-destructive",
  pending: "border-border bg-muted text-muted-foreground",
};

function Stage({ label, status }: { label: string; status: StepStatus }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium", STAGE_TONE[status])} title={`${label}: ${status}`}>
      {status === "running" ? <Loader2 className="size-3 animate-spin" /> : status === "ready" ? <Check className="size-3" /> : status === "stale" ? <AlertTriangle className="size-3" /> : <span className="size-1.5 rounded-full bg-current opacity-60" />}
      {label}
      <span className="font-mono text-[9.5px] uppercase opacity-80">{status}</span>
    </span>
  );
}

export function Editor({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { data: bundle, error, setData, refresh } = useApi<Bundle>(`/api/projects/${projectId}`, {
    interval: (d) => (d?.activeJob || (d && isRunning(d.project.status)) ? 1000 : 5000),
  });
  // user-added styles must resolve before the player props are built
  if (bundle) registerStyles(bundle.styles);
  const playerRef = useRef<PlayerRef | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedWord, setSelectedWord] = useState<number | null>(null);
  const [seekReq, setSeekReq] = useState<{ sceneId: string; n: number } | null>(null);
  const [tab, setTab] = useState("scene");
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [genOpen, setGenOpen] = useState(false);
  const [regenId, setRegenId] = useState<string | null>(null);
  const [rewrite, setRewrite] = useState<"polish" | "fit" | null>(null);
  const [delOpen, setDelOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [building, setBuilding] = useState(false);
  const seekN = useRef(0);

  useEffect(() => {
    if (bundle && title === "") setTitle(bundle.project.title);
  }, [bundle, title]);

  useEffect(() => {
    if (!bundle) return;
    if (!selectedId || !bundle.scenes.some((s) => s.id === selectedId)) setSelectedId(bundle.scenes[0]?.id ?? null);
  }, [bundle, selectedId]);

  const select = useCallback((id: string) => {
    setSelectedId(id);
    setTab((t) => (t === "scene" ? t : "scene"));
    setSeekReq({ sceneId: id, n: ++seekN.current });
  }, []);

  const wrap = useCallback(
    async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
      try {
        const out = await fn();
        if (ok) toast.success(ok);
        return out;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e));
        void refresh();
        return undefined;
      }
    },
    [refresh],
  );

  const ops: Ops = useMemo(
    () => ({
      patchProject: async (patch) => {
        let ok = false;
        await wrap(async () => {
          setData(await api<Bundle>(`/api/projects/${projectId}`, { method: "PATCH", json: patch }));
          ok = true;
        });
        return ok;
      },
      patchScene: async (id, patch) => {
        let ok = false;
        await wrap(async () => {
          setData(await api<Bundle>(`/api/projects/${projectId}/scenes/${id}`, { method: "PATCH", json: patch }));
          ok = true;
        });
        return ok;
      },
      sceneOp: async (op) => {
        let ok = false;
        await wrap(async () => {
          setData(await api<Bundle>(`/api/projects/${projectId}/scenes`, { method: "POST", json: op }));
          ok = true;
        });
        return ok;
      },
      action: async (body, okMsg) => {
        return wrap(async () => {
          const b = await api<Bundle>(`/api/projects/${projectId}/actions`, { method: "POST", json: body });
          setData(b);
          return b;
        }, okMsg);
      },
      uploadSceneImage: async (id, file) => {
        await wrap(async () => {
          const form = new FormData();
          form.set("file", file);
          const b = await api<Bundle & { warning?: string | null }>(`/api/projects/${projectId}/scenes/${id}/image`, { method: "POST", form });
          setData(b);
          if (b.warning) toast.warning(b.warning);
        }, "Image replaced");
      },
      importFile: async (kind, file) => {
        await wrap(async () => {
          const form = new FormData();
          form.set("kind", kind);
          form.set("file", file);
          setData(await api<Bundle>(`/api/projects/${projectId}/import`, { method: "POST", form }));
        }, kind === "music" ? "Music track added" : "Reference added");
      },
      askRegenerate: (id) => setRegenId(id),
      openRewrite: (m) => setRewrite(m),
      rebuild: async () => {
        await wrap(async () => {
          const b = await api<Bundle & { storyboard?: { warnings: string[]; reused: number; created: number } }>(`/api/projects/${projectId}/actions`, { method: "POST", json: { action: "rebuild_storyboard" } });
          setData(b);
          toast.success(`Storyboard rebuilt: ${b.storyboard?.reused ?? 0} scenes kept their art, ${b.storyboard?.created ?? 0} new.`);
        });
      },
    }),
    [projectId, setData, wrap],
  );

  const reorder = useCallback(
    async (order: string[], unlock: boolean) => {
      await ops.sceneOp({ op: "reorder", order, unlockScript: unlock });
    },
    [ops],
  );

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const p = playerRef.current;
      if (e.code === "Space" && t?.tagName !== "BUTTON") {
        e.preventDefault();
        if (p?.isPlaying()) p.pause();
        else p?.play();
      } else if (e.key === "ArrowLeft" && p) {
        p.seekTo(Math.max(0, p.getCurrentFrame() - 30));
      } else if (e.key === "ArrowRight" && p) {
        p.seekTo(p.getCurrentFrame() + 30);
      } else if ((e.key === "ArrowDown" || e.key === "]") && bundle) {
        const i = bundle.scenes.findIndex((s) => s.id === selectedId);
        const n = bundle.scenes[Math.min(bundle.scenes.length - 1, i + 1)];
        if (n) select(n.id);
      } else if ((e.key === "ArrowUp" || e.key === "[") && bundle) {
        const i = bundle.scenes.findIndex((s) => s.id === selectedId);
        const n = bundle.scenes[Math.max(0, i - 1)];
        if (n) select(n.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bundle, selectedId, select]);

  if (error && !bundle) {
    return (
      <div className="mx-auto max-w-xl p-10">
        <ErrorNote>{error}</ErrorNote>
        <Link href="/projects" className="mt-4 inline-flex items-center gap-2 text-sm text-lilac"><ArrowLeft className="size-4" /> Back to projects</Link>
      </div>
    );
  }
  if (!bundle) return <div className="flex items-center gap-2 p-10 text-sm text-muted-foreground"><Spinner /> Opening project…</div>;

  const { project, scenes, activeJob, nextAction: na } = bundle;
  const running = Boolean(activeJob) || isRunning(project.status);
  const selected = scenes.find((s) => s.id === selectedId) ?? null;
  const steps = project.steps;
  const assetsStatus: StepStatus = steps.audio === "running" || steps.visuals === "running" ? "running" : steps.audio === "failed" || steps.visuals === "failed" ? "failed" : steps.audio === "ready" && steps.visuals === "ready" ? "ready" : steps.audio === "stale" || steps.visuals === "stale" || (steps.audio === "ready") !== (steps.visuals === "ready") ? "stale" : steps.audio === "pending" && steps.visuals === "pending" ? "pending" : "stale";
  const storyboardStale = scenes.length > 0 && steps.storyboard === "stale";
  const exportReady = Boolean(project.render);
  const download = (kind: string) => window.open(`/api/projects/${projectId}/export/${kind}`, "_blank");

  async function primary() {
    if (building) return;
    switch (na.id) {
      case "approve_script":
        setBuilding(true);
        try {
          await ops.action({ action: "request_script_approval" });
          await ops.action({ action: "approve_script" }, "Storyboard built");
        } finally {
          setBuilding(false);
        }
        break;
      case "build_storyboard":
        setBuilding(true);
        try {
          await ops.rebuild();
        } finally {
          setBuilding(false);
        }
        break;
      case "review_generation":
      case "generate":
      case "resume":
        setGenOpen(true);
        break;
      case "cancel":
        await ops.action({ action: "cancel" }, "Cancelling after the current step…");
        break;
      case "export":
        download("mp4");
        break;
    }
  }

  async function zip() {
    const out = await wrapZip();
    if (out) window.open(`/api/projects/${projectId}/export/zip`, "_blank");
  }
  async function wrapZip() {
    try {
      toast.message("Building the project package…");
      await api(`/api/projects/${projectId}/actions`, { method: "POST", json: { action: "build_zip" } });
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* header */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-3">
        <Link href="/projects" aria-label="Back to projects" className="rounded-lg p-1.5 text-muted-foreground hover:bg-panel hover:text-foreground"><ArrowLeft className="size-4" /></Link>
        <input
          aria-label="Project title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== project.title && void ops.patchProject({ title })}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="display min-w-[180px] max-w-[520px] flex-1 truncate rounded-md bg-transparent px-1.5 py-0.5 text-[22px] leading-tight outline-none hover:bg-panel focus:bg-panel focus:ring-2 focus:ring-ring/50"
        />
        {project.demo ? <DemoBadge /> : null}
        <StatusChip status={project.status} />
        <div className="ml-auto flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" disabled={!exportReady} />}><Download data-icon="inline-start" /> Export</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onClick={() => download("mp4")}>MP4 · H.264 + AAC</DropdownMenuItem>
              <DropdownMenuItem onClick={() => download("srt")} disabled={!project.render?.srtAssetId}>Subtitles · SRT</DropdownMenuItem>
              <DropdownMenuItem onClick={() => download("audio")} disabled={!project.render?.narrationAssetId}>Narration audio</DropdownMenuItem>
              <DropdownMenuItem onClick={() => download("manifest")} disabled={!project.render?.manifestAssetId}>Job manifest · JSON</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={zip}><FolderArchive /> Project package · ZIP</DropdownMenuItem>
              {steps.render === "stale" ? <><DropdownMenuSeparator /><div className="px-2 py-1.5 text-[11px] text-warning">Edits since the last render are not in these files.</div></> : null}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            onClick={primary}
            disabled={!na.enabled || building || (storyboardStale && na.id !== "approve_script")}
            variant={na.id === "cancel" ? "destructive" : "default"}
            title={na.hint}
            className="min-w-[150px]"
          >
            {na.id === "cancel" ? <Square data-icon="inline-start" /> : na.id === "resume" ? <RotateCcw data-icon="inline-start" /> : na.id === "export" ? <Download data-icon="inline-start" /> : na.id === "approve_script" || na.id === "build_storyboard" ? <Wand2 data-icon="inline-start" /> : <Play data-icon="inline-start" />}
            {building ? "Building storyboard…" : na.label}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More" />}><MoreHorizontal /></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => router.push(`/new?project=${projectId}`)}>Open in wizard</DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onClick={() => setDelOpen(true)}><Trash2 /> Delete project…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2" aria-label="Pipeline stages">
        <Stage label="Draft storyboard" status={scenes.length ? (storyboardStale ? "stale" : "ready") : "pending"} />
        <span className="h-px w-3 bg-border" aria-hidden />
        <Stage label="Generated assets" status={assetsStatus} />
        <span className="h-px w-3 bg-border" aria-hidden />
        <Stage label="Rendered video" status={steps.render} />
        <span className="ml-auto font-mono text-[11px] text-muted-foreground">{scenes.length} scenes · {formatDuration(scenes.reduce((a, s) => a + s.durationMs, 0))}{project.audio ? " · narration measured" : " · estimated"}</span>
      </div>

      {/* banners */}
      <div className="space-y-2 px-4 pt-3 empty:hidden">
        <p className="rounded-xl border border-border bg-panel px-3 py-2 text-[12px] text-muted-foreground lg:hidden">Storyboard editing is designed for a desktop-width screen (1024px or more). You can review the video and project details here.</p>
        {activeJob ? (
          <div className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-3" role="status" aria-live="polite">
            <div className="flex flex-wrap items-center gap-3">
              <Loader2 className="size-4 animate-spin text-primary" />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium capitalize">{activeJob.status === "queued" ? "Queued" : activeJob.step ?? "Working"} {activeJob.status === "running" ? `· ${Math.round(activeJob.progress * 100)}%` : ""}</div>
                <div className="truncate text-[12px] text-muted-foreground">{activeJob.message ?? ""}</div>
              </div>
              {activeJob.cancelRequested ? <span className="text-[12px] text-warning">Cancelling…</span> : null}
            </div>
            <Bar value={activeJob.progress} className="mt-2.5" label="Generation progress" />
            {activeJob.status === "queued" && !bundle.worker.alive ? <p className="mt-2 text-[12px] text-warning">The background worker is offline. Open Kumquat with the desktop icon or run <span className="font-mono">npm run dev</span>; the job will start as soon as it is running.</p> : null}
          </div>
        ) : null}
        {!activeJob && (project.status === "failed" || project.status === "paused") && project.error ? <ErrorNote><b>{project.status === "paused" ? "Paused at the spend ceiling." : "Generation failed."}</b> {project.error} <span className="text-foreground/70">Finished work is kept. Press Resume to continue with only what is missing.</span></ErrorNote> : null}
        {storyboardStale ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-2.5 text-[13px] text-warning">
            <AlertTriangle className="size-4" /> The script changed after the storyboard was built.
            <Button size="sm" variant="outline" className="ml-auto" onClick={() => void ops.rebuild()}>Rebuild storyboard</Button>
          </div>
        ) : null}
        {steps.render === "stale" && project.render && !running && !storyboardStale ? <p className="rounded-xl border border-border bg-panel px-3 py-2 text-[12px] text-muted-foreground">You have edits that are not in the rendered video yet. Use “{na.label}” to update only what changed.</p> : null}
      </div>

      {/* panes */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {scenes.length === 0 ? (
          <div className="grid flex-1 place-items-center p-10 text-center">
            <div className="max-w-sm space-y-3">
              <h2 className="display text-[26px]">No storyboard yet</h2>
              <p className="text-[13.5px] leading-relaxed text-muted-foreground">Approve the script to split it into scenes and draft visual directions. This step is free.</p>
              <Button onClick={primary} disabled={!na.enabled || building}>{building ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Wand2 data-icon="inline-start" />} {building ? "Building storyboard…" : na.label}</Button>
              {building ? <p role="status" className="text-[12.5px] text-lilac">{project.demo ? "Splitting the script into scenes…" : "The writing model is directing the scenes. This usually takes 15 to 25 seconds. Please don’t click again."}</p> : null}
            </div>
          </div>
        ) : (
          <>
            <section aria-label="Storyboard" className={cn("flex min-h-0 shrink-0 flex-col border-border lg:border-r", leftOpen ? "max-h-[40vh] lg:max-h-none lg:w-[330px]" : "lg:w-12")}>
              <div className="flex items-center justify-between border-b border-border px-3 py-2">
                {leftOpen ? <h2 className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">Storyboard</h2> : null}
                <Button variant="ghost" size="icon-xs" aria-label={leftOpen ? "Collapse storyboard" : "Expand storyboard"} onClick={() => setLeftOpen((v) => !v)} className="hidden lg:inline-flex">{leftOpen ? <ChevronsLeft /> : <ChevronsRight />}</Button>
              </div>
              {leftOpen ? <StoryboardPane bundle={bundle} selectedId={selectedId} onSelect={select} onReorder={reorder} onMerge={(id) => void ops.sceneOp({ op: "merge", sceneId: id })} onRegenerate={(id) => setRegenId(id)} /> : null}
            </section>

            <section aria-label="Preview" className="flex min-h-0 min-w-0 flex-1 flex-col">
              <PreviewPane
                bundle={bundle}
                playerRef={playerRef}
                selectedSceneId={selectedId}
                selectedWord={selectedWord}
                onSelectWord={setSelectedWord}
                seekRequest={seekReq}
                onChangeFormat={(f: Format) => f !== project.format && void ops.patchProject({ format: f })}
                onNudge={(index, patch) => void ops.action({ action: "nudge_word", index, ...patch })}
              />
            </section>

            <section aria-label="Details" className={cn("flex min-h-0 shrink-0 flex-col border-border lg:border-l", rightOpen ? "lg:w-[390px]" : "lg:w-12")}>
              <div className="flex items-center justify-between border-b border-border px-3 py-2 lg:flex-row-reverse">
                <Button variant="ghost" size="icon-xs" aria-label={rightOpen ? "Collapse details" : "Expand details"} onClick={() => setRightOpen((v) => !v)} className="hidden lg:inline-flex">{rightOpen ? <ChevronsRight /> : <ChevronsLeft />}</Button>
                {rightOpen ? <h2 className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">Details</h2> : null}
              </div>
              {rightOpen ? <DetailsPane bundle={bundle} scene={selected} ops={ops} tab={tab} onTab={setTab} /> : null}
            </section>
          </>
        )}
      </div>

      <GenerateDialog
        bundle={bundle}
        open={genOpen}
        onClose={() => setGenOpen(false)}
        onBundle={(b) => setData(b)}
        onConfirm={async (cents) => {
          const b = await api<Bundle>(`/api/projects/${projectId}/actions`, { method: "POST", json: { action: na.id === "resume" ? "resume" : "generate", maxSpendCents: cents } });
          setData(b);
          toast.success(bundle.project.demo ? "Generating in DEMO mode" : "Generation started within your spending limit");
          setTab("pipeline");
        }}
      />
      <RegenerateDialog
        bundle={bundle}
        sceneId={regenId}
        onClose={() => setRegenId(null)}
        onConfirm={async (id, cents) => {
          const b = await api<Bundle>(`/api/projects/${projectId}/actions`, { method: "POST", json: { action: "regenerate_scene", sceneId: id, maxSpendCents: cents } });
          setData(b);
          toast.success("Regenerating that scene only");
        }}
      />
      <RewriteDialog projectId={projectId} mode={rewrite} targetSeconds={project.targetSeconds} onClose={() => setRewrite(null)} onAccepted={(b) => setData(b)} />
      <Dialog open={delOpen} onOpenChange={setDelOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete this project?</DialogTitle><DialogDescription>The script, scenes, every generated file and the rendered video are removed from this Mac.</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDelOpen(false)}>Keep it</Button>
            <Button variant="destructive" onClick={async () => { await api(`/api/projects/${projectId}`, { method: "DELETE" }); router.push("/projects"); }}>Delete project</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
