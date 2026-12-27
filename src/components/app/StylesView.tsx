"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Copy, Download, FileUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ArtPreview } from "@/components/common/ArtPreview";
import { api } from "@/components/common/api";
import { useStyles, type StyleRow } from "@/components/common/styles";
import { ErrorNote, PageHeader, Spinner } from "@/components/common/ui";
import { fontOf } from "@/shared/fonts";
import { styleToJson } from "@/shared/style-input";
import { textCaseOf, unregisterStyle } from "@/shared/styles";

const PROMPTS = ["a printer in a workshop with a heavy wooden press and stacks of books", "ships in a harbor at dawn", "a city skyline"];
const SOURCE: Record<string, string> = { text: "from your words", ai: "drafted with AI", json: "imported JSON", duplicate: "copied", image: "from an image" };

export function downloadJson(fileName: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function ImportDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      const out = await api<{ styles: StyleRow[]; warnings: string[] }>("/api/styles/import", { method: "POST", json: { text } });
      toast.success(`Imported ${out.styles.length} style${out.styles.length > 1 ? "s" : ""}: ${out.styles.map((s) => s.name).join(", ")}`);
      for (const w of out.warnings) toast.warning(w);
      setText("");
      onDone();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import styles from JSON</DialogTitle>
          <DialogDescription>Paste one style, a list of styles, or a file exported from Kumquat. Only <span className="font-mono">name</span> and <span className="font-mono">prompt</span> are required; everything else follows <span className="font-mono">basedOn</span>. If anything is wrong, nothing is imported.</DialogDescription>
        </DialogHeader>
        <Textarea aria-label="Style JSON" value={text} onChange={(e) => setText(e.target.value)} rows={12} spellCheck={false} className="font-mono text-[12px]" placeholder={'{\n  "name": "Ottoman Miniature",\n  "prompt": "ottoman miniature painting, gold leaf, flat perspective, rich mineral pigments",\n  "basedOn": "vintage-engraving",\n  "palette": { "paper": "#F1E6CC", "ink": "#2A1E14", "accent": "#B0302A" }\n}'} />
        <div className="flex items-center gap-2">
          <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); e.target.value = ""; }} />
          <Button type="button" variant="outline" size="sm" onClick={() => file.current?.click()}><FileUp data-icon="inline-start" /> Choose a .json file</Button>
        </div>
        {error ? <ErrorNote className="whitespace-pre-line">{error}</ErrorNote> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={go} disabled={busy || !text.trim()}>{busy ? "Importing…" : "Import"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ style, onClose, onDone }: { style: StyleRow | null; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open={Boolean(style)} onOpenChange={(o) => { if (!o) { setError(null); onClose(); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete “{style?.name}”?</DialogTitle>
          <DialogDescription>The style is removed from your library. Export it first if you may want it back.</DialogDescription>
        </DialogHeader>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Keep it</Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              if (!style) return;
              setBusy(true);
              setError(null);
              try {
                await api(`/api/styles/${style.id}`, { method: "DELETE" });
                unregisterStyle(style.id);
                toast.success(`Deleted “${style.name}”`);
                onDone();
                onClose();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StyleCard({ s, onDelete }: { s: StyleRow; onDelete?: () => void }) {
  return (
    <section id={s.id} className="panel grid scroll-mt-6 gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:p-6" aria-labelledby={`style-${s.id}`}>
      <div className="flex min-w-0 flex-col">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id={`style-${s.id}`} className="display text-[30px] leading-tight">{s.name}</h2>
          {s.custom ? <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">yours · {SOURCE[s.source ?? "json"] ?? s.source}</span> : null}
        </div>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">{s.tagline}</p>
        <div className="mt-5 flex gap-2" aria-label="Palette">
          {Object.entries(s.palette).map(([k, v]) => (
            <div key={k} className="text-center">
              <div className="size-9 rounded-lg border border-border" style={{ background: v }} title={`${k} ${v}`} />
              <div className="mt-1 font-mono text-[9px] uppercase text-muted-foreground">{k}</div>
            </div>
          ))}
        </div>
        <dl className="mt-5 grid grid-cols-[110px_1fr] gap-y-2 text-[12.5px]">
          <dt className="text-muted-foreground">Captions</dt>
          <dd>{s.caption.style} · {fontOf(s.caption.font).label} · {s.caption.weight}{textCaseOf(s.caption) === "upper" ? " · caps" : ""}</dd>
          <dt className="text-muted-foreground">Transition</dt>
          <dd>{s.transition.kind} · {s.transition.frames} frames</dd>
          <dt className="text-muted-foreground">Motion</dt>
          <dd>{s.motionDefaults.join(", ")}</dd>
          {s.custom ? (
            <>
              <dt className="text-muted-foreground">Based on</dt>
              <dd>{s.basedOn}</dd>
              <dt className="text-muted-foreground">Used by</dt>
              <dd>{s.usage?.projects ? `${s.usage.projects} project${s.usage.projects > 1 ? "s" : ""}` : "no projects yet"}{s.usage?.isDefault ? " · default in Settings" : ""}</dd>
            </>
          ) : (
            <>
              <dt className="text-muted-foreground">Texture</dt>
              <dd>grain {Math.round(s.texture.grain * 100)}% · paper {Math.round(s.texture.paper * 100)}%{s.texture.registrationDriftPx ? ` · drift ${s.texture.registrationDriftPx}px` : ""}</dd>
            </>
          )}
        </dl>
        <details className="mt-4 text-[12px] text-muted-foreground">
          <summary className="cursor-pointer text-foreground/80">Prompt scaffold</summary>
          <p className="mt-2 leading-relaxed">{s.promptScaffold}.</p>
          <p className="mt-2 leading-relaxed"><span className="text-foreground/70">Avoid:</span> {s.negativePrompt}.</p>
        </details>
        <div className="mt-auto flex flex-wrap gap-2 pt-5">
          <Link href={`/new?style=${s.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Use in a new video <ArrowRight data-icon="inline-end" /></Link>
          {s.custom ? <Link href={`/styles/${s.id}`} className={buttonVariants({ variant: "secondary", size: "sm" })}><Pencil data-icon="inline-start" /> Edit</Link> : null}
          <Link href={`/styles/new?from=${s.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}><Copy data-icon="inline-start" /> {s.custom ? "Duplicate" : "Duplicate & edit"}</Link>
          {s.custom ? <Button variant="ghost" size="sm" onClick={() => downloadJson(`${s.id}.kumquat-style.json`, styleToJson(s))}><Download data-icon="inline-start" /> Export</Button> : null}
          {s.custom && onDelete ? <Button variant="ghost" size="sm" onClick={onDelete} aria-label={`Delete ${s.name}`}><Trash2 data-icon="inline-start" /> Delete</Button> : null}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {PROMPTS.map((p, i) => (
          <ArtPreview key={p} style={s.id} preset={s} seed={10 + i} prompt={p} className="aspect-[9/16] w-full rounded-xl border border-border object-cover" />
        ))}
      </div>
    </section>
  );
}

export function StylesView() {
  const { styles, custom, loading, refresh } = useStyles();
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<StyleRow | null>(null);
  const builtIn = styles.filter((s) => !s.custom);
  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-8 lg:px-10 lg:py-10">
      <PageHeader
        eyebrow="Library"
        title="Style Library"
        description="Each style defines palette, prompt scaffolding, texture, caption treatment, transitions and motion. Add your own by describing it in words, pasting JSON, copying an existing style, or picking colours from an image."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setImporting(true)}><FileUp data-icon="inline-start" /> Import JSON</Button>
            {custom.length ? <Button variant="outline" onClick={() => downloadJson("kumquat-styles.json", { styles: custom.map(styleToJson) })}><Download data-icon="inline-start" /> Export mine</Button> : null}
            <Link href="/styles/new" className={buttonVariants()}><Plus data-icon="inline-start" /> New style</Link>
          </div>
        }
      />

      <section aria-labelledby="yours-h" className="mt-8 space-y-4">
        <h2 id="yours-h" className="eyebrow">Your styles {custom.length ? `· ${custom.length}` : ""}</h2>
        {loading ? <div className="flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner /> Loading…</div> : null}
        {!loading && !custom.length ? (
          <div className="panel flex flex-wrap items-center justify-between gap-4 p-5">
            <p className="max-w-2xl text-[13px] leading-relaxed text-muted-foreground">No styles of your own yet. Describe one in a sentence (free), let the writing model turn your words into a full style, paste JSON, or start from one of the built-in styles below.</p>
            <Link href="/styles/new" className={buttonVariants({ variant: "secondary" })}><Plus data-icon="inline-start" /> New style</Link>
          </div>
        ) : null}
        {custom.map((s) => <StyleCard key={s.id} s={s} onDelete={() => setDeleting(s)} />)}
      </section>

      <section aria-labelledby="builtin-h" className="mt-10 space-y-6">
        <h2 id="builtin-h" className="eyebrow">Built-in</h2>
        {builtIn.map((s) => <StyleCard key={s.id} s={s} />)}
      </section>
      <p className="mt-6 text-[12px] text-muted-foreground">Previews are generated locally as placeholder art. Real projects render each direction through your image provider using its scaffold.</p>

      <ImportDialog open={importing} onClose={() => setImporting(false)} onDone={() => void refresh()} />
      <DeleteDialog style={deleting} onClose={() => setDeleting(null)} onDone={() => void refresh()} />
    </div>
  );
}
