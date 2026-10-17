"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Clock, FilmIcon, FolderOpen, LayoutGrid, List, MoreHorizontal, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api, mediaUrl, useApi } from "@/components/common/api";
import { DemoBadge, EmptyState, ErrorNote, PageHeader, Segmented, Spinner, StatusChip } from "@/components/common/ui";
import { formatDuration, formatUsd, LANGUAGE_LABEL, timeAgo } from "@/shared/format";
import { isRunning } from "@/shared/state";
import { getPreset } from "@/shared/styles";
import { useStyles } from "@/components/common/styles";
import { sampleFor } from "@/shared/samples";
import type { Format, InputMode, Language, ProjectStatus, StyleId } from "@/shared/types";

interface Card {
  id: string;
  title: string;
  mode: InputMode;
  status: ProjectStatus;
  language: Language;
  style: StyleId;
  format: Format;
  demo: boolean;
  previewAssetId: string | null;
  sceneCount: number;
  durationMs: number | null;
  targetSeconds: number;
  actualCostUsd: number | null;
  estimateUsd: number | null;
  hasVideo: boolean;
  createdAt: number;
  updatedAt: number;
}

const MODE_LABEL: Record<InputMode, string> = { topic: "Topic", script: "Script", document: "Document", url: "URL", audio: "Audio" };

export async function createDemoProject(language: Language) {
  const sample = sampleFor(language);
  const created = await api<{ project: { id: string } }>("/api/projects", {
    method: "POST",
    json: {
      mode: "script",
      title: sample.title,
      language: sample.language,
      style: sample.style,
      format: "9:16",
      targetSeconds: 45,
      demo: true,
      keepScript: true,
      scriptText: sample.script,
      options: { hookTitle: true },
    },
  });
  await api(`/api/projects/${created.project.id}/actions`, { method: "POST", json: { action: "approve_script" } });
  return created.project.id;
}

function Thumb({ card }: { card: Card }) {
  const src = mediaUrl(card.id, card.previewAssetId);
  const preset = getPreset(card.style);
  return (
    <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl border border-border" style={{ background: preset.palette.paper }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]" />
      ) : (
        <div className="flex h-full items-center justify-center" style={{ color: preset.palette.ink }}>
          <FilmIcon className="size-8 opacity-30" strokeWidth={1.25} />
        </div>
      )}
      <div className="absolute left-2 top-2 flex gap-1.5">{card.demo ? <DemoBadge /> : null}</div>
      <div className="absolute bottom-2 right-2 rounded-md bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-white">{card.format}</div>
    </div>
  );
}

export function ProjectsView() {
  const router = useRouter();
  useStyles();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [toDelete, setToDelete] = useState<Card | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [demoBusy, setDemoBusy] = useState<Language | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 200);
    return () => clearTimeout(t);
  }, [q]);

  const { data, error, loading, refresh } = useApi<{ projects: Card[] }>(`/api/projects?q=${encodeURIComponent(debounced)}`, {
    interval: (d) => (d?.projects.some((p) => isRunning(p.status)) ? 1500 : 6000),
  });
  const projects = useMemo(() => data?.projects ?? [], [data]);

  async function remove() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api(`/api/projects/${toDelete.id}`, { method: "DELETE" });
      toast.success(`Deleted “${toDelete.title}”`);
      setToDelete(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete the project");
    } finally {
      setDeleting(false);
    }
  }

  async function demo(language: Language) {
    setDemoBusy(language);
    try {
      router.push(`/projects/${await createDemoProject(language)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the demo project");
      setDemoBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-8 lg:px-10 lg:py-10">
      <PageHeader
        eyebrow="Library"
        title="Projects"
        description="Every video you have made, with its script, scenes, assets and cost. Open one to keep editing."
        actions={
          <Link href="/new" className={buttonVariants({ size: "lg", className: "h-9 px-3.5" })}>
            <Plus data-icon="inline-start" /> New Video
          </Link>
        }
      />

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles and scripts" aria-label="Search projects" className="h-9 pl-9" />
        </div>
        <div className="ml-auto">
          <Segmented
            label="Layout"
            value={layout}
            onChange={setLayout}
            options={[
              { value: "grid", label: <LayoutGrid className="size-4" aria-label="Grid" /> },
              { value: "list", label: <List className="size-4" aria-label="List" /> },
            ]}
          />
        </div>
      </div>

      <div className="mt-6">
        {error ? <ErrorNote>Could not load projects: {error}</ErrorNote> : null}
        {loading && !data ? (
          <div className="flex items-center gap-2 py-20 text-sm text-muted-foreground">
            <Spinner /> Loading projects…
          </div>
        ) : null}

        {data && projects.length === 0 && !debounced ? (
          <EmptyState
            icon={<FolderOpen className="size-9" strokeWidth={1.25} />}
            title="No videos yet"
            body="Start from a script, a topic, a document, an article or your own recording. No keys? Try the demo: it renders a real video locally, with no paid calls."
            action={
              <>
                <Link href="/new" className={buttonVariants()}>
                  <Plus data-icon="inline-start" /> New Video
                </Link>
                <Button variant="outline" disabled={demoBusy !== null} onClick={() => demo("en")}>
                  <Sparkles data-icon="inline-start" /> {demoBusy === "en" ? "Creating…" : "Try the English demo"}
                </Button>
                <Button variant="outline" disabled={demoBusy !== null} onClick={() => demo("tr")}>
                  <Sparkles data-icon="inline-start" /> {demoBusy === "tr" ? "Hazırlanıyor…" : "Türkçe demo"}
                </Button>
              </>
            }
          />
        ) : null}

        {data && projects.length === 0 && debounced ? (
          <EmptyState title="No matches" body={`Nothing matches “${debounced}”. Try a different word from the title or script.`} />
        ) : null}

        {layout === "grid" && projects.length > 0 ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-5">
            {projects.map((p) => (
              <li key={p.id} className="group relative">
                <Link href={`/projects/${p.id}`} className="block rounded-2xl border border-transparent p-2 transition-colors hover:border-border hover:bg-panel/60" aria-label={`Open ${p.title}`}>
                  <Thumb card={p} />
                  <div className="mt-3 space-y-2 px-0.5">
                    <h3 className="display line-clamp-2 min-h-[2.4em] text-[20px] leading-[1.15]">{p.title}</h3>
                    <StatusChip status={p.status} />
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3" /> {p.durationMs ? formatDuration(p.durationMs) : `~${formatDuration(p.targetSeconds * 1000)}`}
                      </span>
                      <span>{LANGUAGE_LABEL[p.language]}</span>
                      <span>{MODE_LABEL[p.mode]}</span>
                      <span title={p.actualCostUsd != null ? "Actual provider usage × Settings prices" : "Estimated before generation"}>
                        {p.demo ? "$0.00" : p.actualCostUsd != null ? formatUsd(p.actualCostUsd) : p.estimateUsd != null ? `≈ ${formatUsd(p.estimateUsd)}` : "—"}
                      </span>
                    </div>
                    <div className="text-[11px] text-muted-foreground/80">{timeAgo(p.updatedAt)}</div>
                  </div>
                </Link>
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="absolute right-3 top-3 bg-black/50 text-white opacity-0 backdrop-blur-sm hover:bg-black/70 focus-visible:opacity-100 group-hover:opacity-100" aria-label={`Actions for ${p.title}`} />}>
                    <MoreHorizontal />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setToDelete(p)} className="text-destructive">
                      <Trash2 /> Delete…
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        ) : null}

        {layout === "list" && projects.length > 0 ? (
          <div className="overflow-hidden rounded-2xl border border-border">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-border bg-panel text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Title</th>
                  <th className="hidden px-3 py-2.5 font-medium md:table-cell">Status</th>
                  <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Length</th>
                  <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Language</th>
                  <th className="hidden px-3 py-2.5 font-medium xl:table-cell">Cost</th>
                  <th className="px-3 py-2.5 font-medium">Updated</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id} className="border-b border-border/70 last:border-0 hover:bg-panel/60">
                    <td className="px-4 py-3">
                      <Link href={`/projects/${p.id}`} className="flex items-center gap-3 font-medium hover:text-lilac">
                        <span className="size-10 shrink-0 overflow-hidden rounded-md border border-border" style={{ background: getPreset(p.style).palette.paper }}>
                          {p.previewAssetId ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={mediaUrl(p.id, p.previewAssetId) ?? ""} alt="" className="h-full w-full object-cover object-top" loading="lazy" />
                          ) : null}
                        </span>
                        <span className="line-clamp-1">{p.title}</span>
                        {p.demo ? <DemoBadge /> : null}
                      </Link>
                    </td>
                    <td className="hidden px-3 md:table-cell">
                      <StatusChip status={p.status} />
                    </td>
                    <td className="hidden px-3 text-muted-foreground lg:table-cell">{p.durationMs ? formatDuration(p.durationMs) : `~${formatDuration(p.targetSeconds * 1000)}`}</td>
                    <td className="hidden px-3 text-muted-foreground lg:table-cell">{LANGUAGE_LABEL[p.language]}</td>
                    <td className="hidden px-3 text-muted-foreground xl:table-cell">{p.demo ? "$0.00" : p.actualCostUsd != null ? formatUsd(p.actualCostUsd) : p.estimateUsd != null ? `≈ ${formatUsd(p.estimateUsd)}` : "—"}</td>
                    <td className="px-3 text-muted-foreground">{timeAgo(p.updatedAt)}</td>
                    <td className="pr-3 text-right">
                      <Button variant="ghost" size="icon-sm" onClick={() => setToDelete(p)} aria-label={`Delete ${p.title}`}>
                        <Trash2 className="text-muted-foreground" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      <Dialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this project?</DialogTitle>
            <DialogDescription>
              “{toDelete?.title}” and every generated file in its folder will be removed from this Mac. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToDelete(null)}>
              Keep it
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={remove}>
              {deleting ? "Deleting…" : "Delete project"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
