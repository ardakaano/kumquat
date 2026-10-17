"use client";

import { useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Loader2, Merge, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { mediaUrl } from "@/components/common/api";
import type { Bundle, BundleScene } from "@/components/common/types";
import { TONE_CLASS, sceneBadge } from "./sceneStatus";
import { STYLE_PRESETS } from "@/shared/styles";
import { cn } from "@/lib/utils";

function Card({
  scene,
  bundle,
  selected,
  onSelect,
  onMerge,
  onRegenerate,
  last,
}: {
  scene: BundleScene;
  bundle: Bundle;
  selected: boolean;
  onSelect: () => void;
  onMerge: () => void;
  onRegenerate: () => void;
  last: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: scene.id });
  const badge = sceneBadge(scene, bundle.sceneNeeds[scene.id]);
  const src = mediaUrl(bundle.project.id, scene.imageAssetId);
  const paper = STYLE_PRESETS[scene.styleOverride ?? bundle.project.style].palette.paper;
  const portrait = bundle.project.format === "9:16";
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("relative list-none", isDragging && "z-10 opacity-80")}>
      <div
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        aria-label={`Scene ${scene.idx + 1}`}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onSelect();
          }
        }}
        className={cn("group flex gap-3 rounded-2xl border p-2.5 transition-colors", selected ? "border-primary bg-primary/10" : "border-border bg-panel hover:border-primary/40")}
      >
        <div className="flex flex-col items-center gap-1.5">
          <button type="button" {...attributes} {...listeners} aria-label={`Drag to reorder scene ${scene.idx + 1}`} onClick={(e) => e.stopPropagation()} className="cursor-grab rounded p-0.5 text-muted-foreground hover:text-foreground active:cursor-grabbing">
            <GripVertical className="size-4" />
          </button>
          <span className="font-mono text-[11px] text-muted-foreground">{String(scene.idx + 1).padStart(2, "0")}</span>
        </div>
        <div className={cn("relative shrink-0 overflow-hidden rounded-lg border border-border", portrait ? "h-[92px] w-[52px]" : "h-[52px] w-[92px]")} style={{ background: paper }}>
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />
          ) : null}
          {scene.imageStatus === "generating" ? <div className="absolute inset-0 grid place-items-center bg-black/50"><Loader2 className="size-4 animate-spin text-white" /></div> : null}
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="line-clamp-3 text-[12.5px] leading-snug text-foreground/95">{scene.text}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn("rounded-full border px-2 py-px text-[10px] font-medium", TONE_CLASS[badge.tone])}>{badge.label}</span>
            <span className="font-mono text-[10px] text-muted-foreground">{(scene.durationMs / 1000).toFixed(1)}s</span>
            <span className="font-mono text-[10px] text-muted-foreground">{scene.transition}</span>
            {scene.styleOverride ? <span className="rounded border border-border px-1 font-mono text-[9px] text-muted-foreground">{STYLE_PRESETS[scene.styleOverride].name}</span> : null}
          </div>
          {scene.error ? <p className="line-clamp-2 text-[10.5px] text-destructive">{scene.error}</p> : null}
        </div>
        <div className="flex flex-col gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`Regenerate scene ${scene.idx + 1}`} onClick={(e) => { e.stopPropagation(); onRegenerate(); }} disabled={scene.imageSource === "uploaded"} />}><RefreshCw /></TooltipTrigger>
            <TooltipContent>{scene.imageSource === "uploaded" ? "Uploaded image" : "Regenerate this scene only"}</TooltipContent>
          </Tooltip>
          {!last ? (
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`Merge scene ${scene.idx + 1} with the next`} onClick={(e) => { e.stopPropagation(); onMerge(); }} />}><Merge /></TooltipTrigger>
              <TooltipContent>Merge with next scene</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function StoryboardPane({
  bundle,
  selectedId,
  onSelect,
  onReorder,
  onMerge,
  onRegenerate,
}: {
  bundle: Bundle;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onReorder: (order: string[], unlock: boolean) => Promise<void>;
  onMerge: (id: string) => void;
  onRegenerate: (id: string) => void;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const [pending, setPending] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = bundle.scenes.map((s) => s.id);

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const next = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    if (bundle.project.keepScript) setPending(next);
    else void onReorder(next, false);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" aria-label="Scenes">
            {bundle.scenes.map((s, i) => (
              <Card key={s.id} scene={s} bundle={bundle} selected={s.id === selectedId} onSelect={() => onSelect(s.id)} onMerge={() => onMerge(s.id)} onRegenerate={() => onRegenerate(s.id)} last={i === bundle.scenes.length - 1} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <Dialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reordering changes your script</DialogTitle>
            <DialogDescription>Keep Original Script is on. Moving scenes changes the spoken order, so the script is unlocked and the previous order is saved in version history. Narration will need to be generated again.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>Cancel</Button>
            <Button disabled={busy} onClick={async () => { setBusy(true); await onReorder(pending!, true); setBusy(false); setPending(null); }}>{busy ? "Reordering…" : "Unlock and reorder"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
