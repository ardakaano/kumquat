"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Copy, Download, FileUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/common/ui";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/components/common/api";
import { useStyles } from "@/components/common/styles";
import { useTemplates, type TemplateStyleOption } from "@/components/common/templates";
import { ErrorNote, Field, Note, PageHeader, Spinner } from "@/components/common/ui";
import { downloadJson } from "@/components/app/StylesView";
import { LANGUAGE_LABEL } from "@/shared/format";
import { findPreset, getPreset } from "@/shared/styles";
import { templateToJson, type Template } from "@/shared/templates";
import { CAPTION_STYLES, FORMATS, INPUT_MODES, LANGUAGES, type CaptionStyle, type Format, type InputMode, type Language, type StyleId } from "@/shared/types";

const MODE_LABEL: Record<InputMode, string> = {
  script: "Script to Video",
  topic: "Topic to Video",
  document: "Document to Video",
  url: "URL to Video",
  audio: "Audio to Video",
};

const CAPTION_LABEL: Record<CaptionStyle, string> = {
  auto: "Automatic (follows the style)",
  phrase: "Phrase with highlighted word",
  word: "One word at a time",
  classic: "Classic subtitles",
  off: "No captions",
};

const BLANK_FORM: TemplateForm = {
  name: "",
  description: "",
  mode: "script",
  language: "en",
  style: "sketchy-halftone",
  format: "9:16",
  targetSeconds: 45,
  captionStyle: "auto",
  hookTitle: true,
};

interface TemplateForm {
  name: string;
  description: string;
  mode: InputMode;
  language: Language;
  style: StyleId;
  format: Format;
  targetSeconds: number;
  captionStyle: CaptionStyle;
  hookTitle: boolean;
}

type EditorState = { mode: "new" | "edit" | "duplicate"; id?: string; initial: TemplateForm };

function formOf(t: Template, copy = false): TemplateForm {
  return {
    name: copy ? `${t.name} (copy)`.slice(0, 60) : t.name,
    description: t.description,
    mode: t.mode,
    language: t.language,
    style: t.style,
    format: t.format,
    targetSeconds: t.targetSeconds,
    captionStyle: t.captionStyle,
    hookTitle: t.hookTitle,
  };
}

function TemplateCard({ t, onEdit, onDuplicate, onDelete }: { t: Template; onEdit?: () => void; onDuplicate?: () => void; onDelete?: () => void }) {
  const p = getPreset(t.style);
  const styleName = findPreset(t.style)?.name ?? `${t.style} (missing style)`;
  return (
    <li className="panel flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex gap-1.5" aria-hidden>
          {[p.palette.paper, p.palette.ink, p.palette.accent, p.palette.accent2].map((c) => (
            <span key={c} className="size-5 rounded-full border border-border" style={{ background: c }} />
          ))}
        </div>
        {t.custom ? <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">yours</span> : null}
      </div>
      <h2 className="display mt-4 text-[26px] leading-tight">{t.name}</h2>
      {t.description ? <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{t.description}</p> : null}
      <div className="mt-4 flex flex-wrap gap-1.5 text-[11px]">
        {[MODE_LABEL[t.mode], LANGUAGE_LABEL[t.language], `${t.targetSeconds}s`, t.format, styleName, `captions: ${t.captionStyle}`].map((c) => (
          <span key={c} className="rounded-md border border-border bg-muted/60 px-2 py-0.5 text-muted-foreground">{c}</span>
        ))}
      </div>
      <details className="mt-4 rounded-xl border border-border bg-background p-3 text-[12px] text-muted-foreground">
        <summary className="cursor-pointer text-foreground/80">Template JSON</summary>
        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed">{JSON.stringify(templateToJson(t), null, 2)}</pre>
      </details>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
        <Link href={`/new?template=${encodeURIComponent(t.id)}`} className={buttonVariants({ size: "sm" })}>
          Use template <ArrowRight data-icon="inline-end" />
        </Link>
        {t.custom ? (
          <>
            {onEdit ? <Button variant="secondary" size="sm" onClick={onEdit}><Pencil data-icon="inline-start" /> Edit</Button> : null}
            <Button variant="ghost" size="sm" onClick={() => downloadJson(`${t.id}.kumquat-template.json`, templateToJson(t))}><Download data-icon="inline-start" /> Export</Button>
            {onDelete ? <Button variant="ghost" size="sm" onClick={onDelete} aria-label={`Delete ${t.name}`}><Trash2 data-icon="inline-start" /> Delete</Button> : null}
          </>
        ) : onDuplicate ? (
          <Button variant="ghost" size="sm" onClick={onDuplicate}><Copy data-icon="inline-start" /> Duplicate</Button>
        ) : null}
      </div>
    </li>
  );
}

function TemplateEditorDialog({ editor, styles, onClose, onSaved }: { editor: EditorState; styles: TemplateStyleOption[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<TemplateForm>(editor.initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof TemplateForm>(k: K, v: TemplateForm[K]) => setForm((s) => ({ ...s, [k]: v }));
  const secondsValid = Number.isFinite(form.targetSeconds) && form.targetSeconds >= 10 && form.targetSeconds <= 300;
  const canSave = form.name.trim().length >= 2 && secondsValid;
  const title = editor.mode === "edit" ? "Edit template" : editor.mode === "duplicate" ? "Duplicate template" : "New template";

  async function save() {
    if (!canSave || busy) return;
    setBusy(true);
    setError(null);
    try {
      const template = { ...form, name: form.name.trim(), description: form.description.trim(), targetSeconds: Math.round(form.targetSeconds) };
      if (editor.mode === "edit" && editor.id) await api(`/api/templates/${encodeURIComponent(editor.id)}`, { method: "PUT", json: { template } });
      else await api("/api/templates", { method: "POST", json: { template, source: editor.mode === "duplicate" ? "duplicate" : "form" } });
      toast.success(editor.mode === "edit" ? "Template updated" : "Template saved");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>A template only pre-fills the wizard (mode, style, language, length, format, captions). Nothing is generated when you save it.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="tpl-name" className="sm:col-span-2">
              <Input id="tpl-name" value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={60} placeholder="e.g. Weekly Turkish explainer" autoFocus />
            </Field>
            <Field label="Description (optional)" htmlFor="tpl-desc" className="sm:col-span-2">
              <Input id="tpl-desc" value={form.description} onChange={(e) => set("description", e.target.value)} maxLength={240} placeholder="One line about when to use it" />
            </Field>
            <Field label="Starts from" htmlFor="tpl-mode">
              <NativeSelect id="tpl-mode" value={form.mode} onChange={(e) => set("mode", e.target.value as InputMode)}>
                {INPUT_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Language" htmlFor="tpl-lang">
              <NativeSelect id="tpl-lang" value={form.language} onChange={(e) => set("language", e.target.value as Language)}>
                {LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_LABEL[l]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Style" htmlFor="tpl-style" className="sm:col-span-2">
              <NativeSelect id="tpl-style" value={form.style} onChange={(e) => set("style", e.target.value)}>
                {styles.map((s) => <option key={s.id} value={s.id}>{s.name}{s.custom ? " (yours)" : ""}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Format" htmlFor="tpl-format">
              <NativeSelect id="tpl-format" value={form.format} onChange={(e) => set("format", e.target.value as Format)}>
                {FORMATS.map((f) => <option key={f} value={f}>{f === "9:16" ? "9:16 vertical" : "16:9 landscape"}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Target length (seconds)" htmlFor="tpl-seconds" hint={secondsValid ? "10 to 300 seconds" : "Use a whole number between 10 and 300"}>
              <Input id="tpl-seconds" type="number" min={10} max={300} step={1} value={Number.isFinite(form.targetSeconds) ? form.targetSeconds : ""} onChange={(e) => set("targetSeconds", e.target.value === "" ? Number.NaN : Number(e.target.value))} />
            </Field>
            <Field label="Captions" htmlFor="tpl-captions">
              <NativeSelect id="tpl-captions" value={form.captionStyle} onChange={(e) => set("captionStyle", e.target.value as CaptionStyle)}>
                {CAPTION_STYLES.map((c) => <option key={c} value={c}>{CAPTION_LABEL[c]}</option>)}
              </NativeSelect>
            </Field>
            <label className="flex items-center gap-2.5 self-end pb-2 text-[12.5px]">
              <Switch checked={form.hookTitle} onCheckedChange={(v) => set("hookTitle", v)} aria-label="Show the hook as an on-screen title" />
              <span>Show the hook as an on-screen title</span>
            </label>
          </div>
          {error ? <ErrorNote className="whitespace-pre-line">{error}</ErrorNote> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="button" onClick={() => void save()} disabled={!canSave || busy}>{busy ? "Saving…" : editor.mode === "edit" ? "Save template" : "Create template"}</Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const TEMPLATE_PLACEHOLDER = JSON.stringify(
  {
    kumquatTemplate: 1,
    name: "Weekly Turkish explainer",
    description: "45-second vertical explainer in Turkish with phrase captions.",
    mode: "script",
    language: "tr",
    style: "sketchy-halftone",
    format: "9:16",
    targetSeconds: 45,
    captionStyle: "phrase",
    hookTitle: true,
  },
  null,
  2,
);

function ImportTemplatesDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  async function go() {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const out = await api<{ templates: Template[]; warnings: string[] }>("/api/templates/import", { method: "POST", json: { text } });
      toast.success(`Imported ${out.templates.length} template${out.templates.length > 1 ? "s" : ""}: ${out.templates.map((t) => t.name).join(", ")}`);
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
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setError(null); onClose(); } }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import templates from JSON</DialogTitle>
          <DialogDescription>Paste one template, a list, or a .json file exported from Kumquat. Only <span className="font-mono">name</span> is required; mode, style, language, format, length and captions fall back to sensible defaults. If anything is wrong, nothing is imported.</DialogDescription>
        </DialogHeader>
        <Textarea aria-label="Template JSON" value={text} onChange={(e) => setText(e.target.value)} rows={12} spellCheck={false} className="font-mono text-[12px]" placeholder={TEMPLATE_PLACEHOLDER} />
        <div className="flex flex-wrap items-center gap-2">
          <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); e.target.value = ""; }} />
          <Button type="button" variant="outline" size="sm" onClick={() => file.current?.click()}><FileUp data-icon="inline-start" /> Choose a .json file</Button>
          <span className="text-[11.5px] text-muted-foreground">Styles referenced by id must exist in your Style Library.</span>
        </div>
        {error ? <ErrorNote className="whitespace-pre-line">{error}</ErrorNote> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={() => void go()} disabled={busy || !text.trim()}>{busy ? "Importing…" : "Import"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteTemplateDialog({ template, onClose, onDone }: { template: Template | null; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open={Boolean(template)} onOpenChange={(o) => { if (!o && !busy) { setError(null); onClose(); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete “{template?.name}”?</DialogTitle>
          <DialogDescription>The template is removed from your library. Projects already created from it are not affected. Export it first if you may want it back.</DialogDescription>
        </DialogHeader>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Keep it</Button>
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              if (!template) return;
              setBusy(true);
              setError(null);
              try {
                await api(`/api/templates/${encodeURIComponent(template.id)}`, { method: "DELETE" });
                toast.success(`Deleted “${template.name}”`);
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

export function TemplatesView() {
  const { custom, builtIn, styles, loading, error, refresh } = useTemplates();
  useStyles();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<Template | null>(null);

  if (error) return <div className="p-8"><ErrorNote>Could not load templates: {error}</ErrorNote></div>;
  if (loading) return <div className="flex items-center gap-2 p-10 text-sm text-muted-foreground"><Spinner /> Loading templates…</div>;

  const openNew = () => setEditor({ mode: "new", initial: { ...BLANK_FORM, style: styles[0]?.id ?? BLANK_FORM.style } });

  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-8 lg:px-10 lg:py-10">
      <PageHeader
        eyebrow="Library"
        title="Templates"
        description="A template pre-fills the wizard (mode, style, language, length, format, captions); nothing is generated until you approve it. Save your own, or paste / upload a template JSON and use it in one click."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setImporting(true)}><FileUp data-icon="inline-start" /> Import JSON</Button>
            <Button onClick={openNew}><Plus data-icon="inline-start" /> New template</Button>
          </div>
        }
      />

      <section aria-labelledby="yours-templates-h" className="mt-8 space-y-4">
        <h2 id="yours-templates-h" className="eyebrow">Your templates {custom.length ? `· ${custom.length}` : ""}</h2>
        {custom.length ? (
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {custom.map((t) => (
              <TemplateCard
                key={t.id}
                t={t}
                onEdit={() => setEditor({ mode: "edit", id: t.id, initial: formOf(t) })}
                onDelete={() => setDeleting(t)}
              />
            ))}
          </ul>
        ) : (
          <div className="panel flex flex-wrap items-center justify-between gap-4 p-5">
            <p className="max-w-2xl text-[13px] leading-relaxed text-muted-foreground">
              No templates of your own yet. Fill in a short form, paste or upload JSON, or duplicate a built-in below and change a few fields. Saved templates show up here and can be exported as JSON.
            </p>
            <Button variant="secondary" onClick={openNew}><Plus data-icon="inline-start" /> New template</Button>
          </div>
        )}
      </section>

      <section aria-labelledby="builtin-templates-h" className="mt-10 space-y-4">
        <h2 id="builtin-templates-h" className="eyebrow">Built-in</h2>
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {builtIn.map((t) => (
            <TemplateCard key={t.id} t={t} onDuplicate={() => setEditor({ mode: "duplicate", initial: formOf(t, true) })} />
          ))}
        </ul>
      </section>

      <Note className="mt-6">Templates only pre-fill the wizard. To change colours, prompts or captions, edit the style in the <Link href="/styles" className="underline underline-offset-4">Style Library</Link>.</Note>

      {editor ? (
        <TemplateEditorDialog
          key={`${editor.mode}-${editor.id ?? "new"}-${editor.initial.name}`}
          editor={editor}
          styles={styles}
          onClose={() => setEditor(null)}
          onSaved={() => { setEditor(null); void refresh(); }}
        />
      ) : null}
      <ImportTemplatesDialog open={importing} onClose={() => setImporting(false)} onDone={() => void refresh()} />
      <DeleteTemplateDialog template={deleting} onClose={() => setDeleting(null)} onDone={() => void refresh()} />
    </div>
  );
}
