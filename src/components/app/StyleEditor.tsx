"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Braces, Copy, Download, FileUp, ImageIcon, Loader2, PenLine, Save, Sparkles, Trash2, Wand2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ArtPreview } from "@/components/common/ArtPreview";
import { CaptionDesigner, ColourInput } from "@/components/common/CaptionDesigner";
import { api, ApiFailure } from "@/components/common/api";
import { useStyles, type StyleUsage } from "@/components/common/styles";
import { ErrorNote, Field, NativeSelect, Note, PageHeader, Segmented, Spinner } from "@/components/common/ui";
import { downloadJson } from "@/components/app/StylesView";
import { cn } from "@/lib/utils";
import {
  StyleInputError,
  dominantColours,
  lookFromStyleCaption,
  normalizeStyleInput,
  paletteFromColours,
  parseStyleJson,
  styleCaptionFromLook,
  styleInputFromText,
  styleToJson,
  type StyleInput,
} from "@/shared/style-input";
import { STYLE_PRESETS, buildImagePrompt, type StylePreset, type StyleSource } from "@/shared/styles";
import { MOTIONS, STYLE_IDS, TRANSITIONS, type BuiltinStyleId, type Motion } from "@/shared/types";

const BLANK: StyleInput = { name: "", prompt: "", basedOn: "minimal-illustrated" };
const PROMPTS = ["a printer in a workshop with a heavy wooden press", "ships in a harbor at dawn", "an old library with tall windows"];
const PALETTE_KEYS = ["paper", "ink", "accent", "accent2", "muted"] as const;
const PALETTE_LABEL: Record<(typeof PALETTE_KEYS)[number], string> = { paper: "Paper (background)", ink: "Ink (lines)", accent: "Accent", accent2: "Second accent", muted: "Muted" };

async function coloursFromImage(file: File): Promise<string[]> {
  const bmp = await createImageBitmap(file);
  const scale = 96 / Math.max(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * scale));
  c.height = Math.max(1, Math.round(bmp.height * scale));
  const g = c.getContext("2d");
  if (!g) return [];
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return dominantColours(g.getImageData(0, 0, c.width, c.height).data, 6);
}

type Start = "describe" | "json" | "copy";

export function StyleEditor({ id }: { id?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { styles, ai, refresh } = useStyles();
  const [input, setInput] = useState<StyleInput>(BLANK);
  const [source, setSource] = useState<StyleSource>("text");
  const [loaded, setLoaded] = useState(!id);
  const [usage, setUsage] = useState<StyleUsage | null>(null);
  const [start, setStart] = useState<Start>("describe");
  const [descName, setDescName] = useState("");
  const [desc, setDesc] = useState("");
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [rawMode, setRawMode] = useState(false);
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const fileJson = useRef<HTMLInputElement>(null);
  const fileImage = useRef<HTMLInputElement>(null);
  const booted = useRef(false);

  // load an existing style, or start from ?from=<id>
  useEffect(() => {
    if (booted.current) return;
    if (id) {
      booted.current = true;
      api<{ style: StylePreset; usage: StyleUsage | null }>(`/api/styles/${id}`)
        .then((r) => {
          setInput(styleToJson(r.style) as StyleInput);
          setSource(r.style.source ?? "json");
          setUsage(r.usage);
          setLoaded(true);
        })
        .catch((e) => setError(e instanceof Error ? e.message : String(e)));
      return;
    }
    const from = params.get("from");
    if (!from) {
      booted.current = true;
      return;
    }
    const s = styles.find((x) => x.id === from);
    if (!s) return; // wait for the list
    booted.current = true;
    setInput({ ...(styleToJson(s) as StyleInput), name: `${s.name} (copy)`.slice(0, 60) });
    setSource("duplicate");
    setStart("copy");
    setTouched(true);
  }, [id, params, styles]);

  const result = useMemo(() => {
    try {
      const r = normalizeStyleInput(input, { keepId: id ?? "new-style", source });
      return { preset: r.preset, warnings: r.warnings, issues: [] as string[] };
    } catch (e) {
      return { preset: null, warnings: [] as string[], issues: e instanceof StyleInputError ? e.issues : [String(e)] };
    }
  }, [input, id, source]);
  const basedOn: BuiltinStyleId = STYLE_IDS.includes(input.basedOn as BuiltinStyleId) ? (input.basedOn as BuiltinStyleId) : "minimal-illustrated";
  // the preview keeps working while the form is incomplete: missing required fields get stand-ins
  const preview = useMemo<StylePreset>(() => {
    if (result.preset) return result.preset;
    try {
      const prompt = typeof input.prompt === "string" && input.prompt.trim().length >= 10 ? input.prompt : STYLE_PRESETS[basedOn].promptScaffold;
      return normalizeStyleInput({ ...input, name: input.name && String(input.name).trim().length >= 2 ? input.name : "Untitled", prompt }, { keepId: id ?? "new-style" }).preset;
    } catch {
      return { ...STYLE_PRESETS[basedOn], id: id ?? "new-style", custom: true, basedOn };
    }
  }, [result.preset, input, basedOn, id]);
  const set = (patch: Partial<StyleInput>) => {
    setTouched(true);
    setInput((s) => ({ ...s, ...patch }));
  };
  const look = useMemo(() => lookFromStyleCaption(input.caption), [input.caption]);
  const captionBase = useMemo(() => ({ ...preview, caption: STYLE_PRESETS[basedOn].caption }), [preview, basedOn]);
  const samplePrompt = buildImagePrompt({ visualPrompt: "An old printer at a heavy wooden press, sunlight through a window", presetId: preview.id, preset: preview, format: "9:16" });

  function useWords() {
    setInput(styleInputFromText(descName, desc));
    setSource("text");
    setTouched(true);
    toast.success("Your words are now the style. Adjust anything below.");
  }

  async function improveWithAi() {
    setBusy("ai");
    setError(null);
    try {
      const r = await api<{ input: StyleInput; warnings: string[]; costUsd: number }>("/api/styles/draft", { method: "POST", json: { name: descName, description: desc, ai: true } });
      setInput(r.input);
      setSource("ai");
      setTouched(true);
      toast.success(`${ai?.provider ?? "The writing model"} drafted the style (about $${r.costUsd.toFixed(3)}). Review it below.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function loadJson() {
    setJsonError(null);
    try {
      const items = parseStyleJson(jsonText);
      if (items.length > 1) {
        setBusy("import");
        const out = await api<{ styles: StylePreset[] }>("/api/styles/import", { method: "POST", json: { text: jsonText } });
        toast.success(`Imported ${out.styles.length} styles.`);
        await refresh();
        router.push("/styles");
        return;
      }
      normalizeStyleInput(items[0]);
      setInput(items[0] as StyleInput);
      setSource("json");
      setTouched(true);
    } catch (e) {
      setJsonError(e instanceof StyleInputError ? e.issues.join("\n") : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function paletteFromImage(file: File) {
    setBusy("image");
    try {
      const colours = await coloursFromImage(file);
      if (!colours.length) throw new Error("No colours found in that image.");
      set({ palette: paletteFromColours(colours, STYLE_PRESETS[basedOn].palette) });
      if (!id && source === "text" && !input.prompt) setSource("image");
      toast.success("Palette taken from the image. Nothing was uploaded.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    try {
      const r = id
        ? await api<{ style: StylePreset; warnings: string[] }>(`/api/styles/${id}`, { method: "PUT", json: { style: input } })
        : await api<{ style: StylePreset; warnings: string[] }>("/api/styles", { method: "POST", json: { style: input, source } });
      for (const w of r.warnings) toast.warning(w);
      toast.success(id ? `Saved “${r.style.name}”` : `Added “${r.style.name}” to your library`);
      await refresh();
      router.push(`/styles#${r.style.id}`);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  async function remove() {
    if (!id || !confirm(`Delete “${input.name}”? Export it first if you may want it back.`)) return;
    setBusy("delete");
    try {
      await api(`/api/styles/${id}`, { method: "DELETE" });
      toast.success("Style deleted");
      await refresh();
      router.push("/styles");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  if (!loaded) {
    return <div className="flex items-center gap-2 p-10 text-[13px] text-muted-foreground">{error ? <ErrorNote>{error}</ErrorNote> : <><Spinner /> Loading style…</>}</div>;
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-8 lg:px-10 lg:py-10">
      <Link href="/styles" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Style Library</Link>
      <PageHeader eyebrow={id ? "Edit style" : "New style"} title={id ? input.name || "Untitled style" : "Add a style"} description={id ? "Changes apply to every project that uses this style." : "Start from words, JSON or an existing style, then fine-tune. Nothing is generated or billed while you design."} />

      {!id ? (
        <section aria-label="Start from" className="panel mt-6 space-y-4 p-5">
          <Segmented
            label="Start from"
            value={start}
            onChange={setStart}
            options={[
              { value: "describe", label: <span className="inline-flex items-center gap-1.5"><PenLine className="size-3.5" /> Describe in words</span> },
              { value: "json", label: <span className="inline-flex items-center gap-1.5"><Braces className="size-3.5" /> Paste JSON</span> },
              { value: "copy", label: <span className="inline-flex items-center gap-1.5"><Copy className="size-3.5" /> Copy a style</span> },
            ]}
          />
          {start === "describe" ? (
            <div className="space-y-3">
              <div className="grid gap-3 md:grid-cols-[240px_minmax(0,1fr)]">
                <Field label="Name" htmlFor="d-name"><Input id="d-name" value={descName} onChange={(e) => setDescName(e.target.value)} placeholder="Ottoman Miniature" maxLength={60} /></Field>
                <Field label="Describe the look" htmlFor="d-desc" hint="Medium, line, shading, texture, colours, mood. Any language; hex codes like #B0302A become the palette.">
                  <Textarea id="d-desc" value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} placeholder="Osmanlı minyatürü gibi: düz perspektif, altın varak, mineral boyalar, ince kontur, kırmızı #B0302A ve lacivert #1F2D5A" />
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={useWords} disabled={desc.trim().length < 10}><Wand2 data-icon="inline-start" /> Use my words · free</Button>
                <Button variant="secondary" onClick={improveWithAi} disabled={desc.trim().length < 10 || busy === "ai" || !ai?.available} title={ai?.available ? undefined : "Needs the selected writing provider's API key in Settings"}>
                  {busy === "ai" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Sparkles data-icon="inline-start" />} Improve with {ai?.provider ?? "AI"} · ≈ ${ai ? ai.estimateUsd.toFixed(3) : "0.01"}
                </Button>
                <span className="text-[11.5px] text-muted-foreground">{ai?.available ? `${ai.provider ?? "The writing model"} writes an English prompt, an avoid list and a palette from your words. One small paid call, only when you click.` : "Add a writing provider key (Anthropic or OpenRouter) in Settings to expand your words with AI."}</span>
              </div>
            </div>
          ) : start === "json" ? (
            <div className="space-y-3">
              <Textarea aria-label="Style JSON" value={jsonText} onChange={(e) => setJsonText(e.target.value)} rows={9} spellCheck={false} className="font-mono text-[12px]" placeholder={'{\n  "name": "Ottoman Miniature",\n  "prompt": "ottoman miniature painting, flat perspective, gold leaf, mineral pigments, fine outlines",\n  "basedOn": "vintage-engraving",\n  "palette": { "paper": "#F1E6CC", "ink": "#2A1E14", "accent": "#B0302A", "accent2": "#1F2D5A" },\n  "caption": { "font": "playfair", "textCase": "as-written", "plate": "#2A1E14" }\n}'} />
              <div className="flex flex-wrap items-center gap-2">
                <input ref={fileJson} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setJsonText(await f.text()); e.target.value = ""; }} />
                <Button variant="outline" onClick={() => fileJson.current?.click()}><FileUp data-icon="inline-start" /> Choose a .json file</Button>
                <Button onClick={loadJson} disabled={!jsonText.trim() || busy === "import"}>{busy === "import" ? "Importing…" : "Load"}</Button>
                <span className="text-[11.5px] text-muted-foreground">Required: <span className="font-mono">name</span>, <span className="font-mono">prompt</span>. Optional: basedOn, tagline, negative, palette, caption, texture, transition, motion. A list imports every style at once.</span>
              </div>
              {jsonError ? <ErrorNote className="whitespace-pre-line">{jsonError}</ErrorNote> : null}
            </div>
          ) : (
            <div role="radiogroup" aria-label="Copy a style" className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
              {styles.map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={false} onClick={() => { setInput({ ...(styleToJson(s) as StyleInput), name: `${s.name} (copy)`.slice(0, 60) }); setSource("duplicate"); setTouched(true); }} className="overflow-hidden rounded-xl border border-border bg-background text-left hover:border-primary/50">
                  <ArtPreview style={s.id} preset={s} seed={12} prompt={PROMPTS[0]} width={150} height={110} className="h-[90px] w-full object-cover" />
                  <div className="truncate px-2.5 py-2 text-[12px] font-medium">{s.name}</div>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-6">
          <section className="panel space-y-4 p-5" aria-labelledby="basics-h">
            <div className="flex items-center justify-between gap-3">
              <h2 id="basics-h" className="text-[14px] font-semibold">Style</h2>
              <Button variant="ghost" size="sm" onClick={() => { if (!rawMode) setRaw(JSON.stringify(input, null, 2)); setRawMode(!rawMode); }}><Braces data-icon="inline-start" /> {rawMode ? "Back to the form" : "Edit as JSON"}</Button>
            </div>
            {rawMode ? (
              <div className="space-y-2">
                <Textarea aria-label="Style as JSON" value={raw} onChange={(e) => setRaw(e.target.value)} rows={22} spellCheck={false} className="font-mono text-[12px]" />
                <Button
                  onClick={() => {
                    try {
                      const [item] = parseStyleJson(raw);
                      setInput(item as StyleInput);
                      setTouched(true);
                      setRawMode(false);
                    } catch (e) {
                      toast.error(e instanceof StyleInputError ? e.issues.join("\n") : String(e));
                    }
                  }}
                >
                  Apply JSON
                </Button>
              </div>
            ) : (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Name" htmlFor="s-name"><Input id="s-name" value={input.name ?? ""} onChange={(e) => set({ name: e.target.value })} maxLength={60} /></Field>
                  <Field label="Placeholder art and defaults from" htmlFor="s-based" hint="Used for DEMO art and anything you leave out.">
                    <NativeSelect id="s-based" value={basedOn} onChange={(e) => set({ basedOn: e.target.value as BuiltinStyleId })}>
                      {STYLE_IDS.map((b) => <option key={b} value={b}>{STYLE_PRESETS[b].name}</option>)}
                    </NativeSelect>
                  </Field>
                </div>
                <Field label="One-line description" htmlFor="s-tag"><Input id="s-tag" value={input.tagline ?? ""} onChange={(e) => set({ tagline: e.target.value })} maxLength={200} placeholder="Shown in the library and the style picker" /></Field>
                <Field label="Image prompt (added to every scene)" htmlFor="s-prompt" hint="Describe the medium and finish, not the subject: each scene adds its own subject. English works best.">
                  <Textarea id="s-prompt" value={input.prompt ?? ""} onChange={(e) => set({ prompt: e.target.value })} rows={4} />
                </Field>
                <Field label="Avoid" htmlFor="s-neg" hint="Comma-separated. Keep “text, watermark, lettering” so models do not write words into images.">
                  <Textarea id="s-neg" value={input.negative ?? ""} onChange={(e) => set({ negative: e.target.value })} rows={2} placeholder={STYLE_PRESETS[basedOn].negativePrompt} />
                </Field>
              </>
            )}
          </section>

          {!rawMode ? (
            <>
              <section className="panel space-y-4 p-5" aria-labelledby="pal-h">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="pal-h" className="text-[14px] font-semibold">Palette</h2>
                  <div className="flex items-center gap-2">
                    <input ref={fileImage} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void paletteFromImage(f); e.target.value = ""; }} />
                    <Button variant="outline" size="sm" onClick={() => fileImage.current?.click()} disabled={busy === "image"}><ImageIcon data-icon="inline-start" /> Pick colours from an image</Button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {PALETTE_KEYS.map((k) => (
                    <Field key={k} label={PALETTE_LABEL[k]}>
                      <ColourInput label={PALETTE_LABEL[k]} value={preview.palette[k]} onChange={(v) => set({ palette: { ...input.palette, [k]: v } })} swatches={[]} />
                    </Field>
                  ))}
                </div>
                <p className="text-[11.5px] text-muted-foreground">The palette colours the placeholder art, the background between scenes and the title card. Mention colours in the prompt too if the image model should use them.</p>
              </section>

              <section className="panel space-y-4 p-5" aria-labelledby="cap-h">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="cap-h" className="text-[14px] font-semibold">Captions</h2>
                  <Field label="Default caption mode" htmlFor="s-capmode">
                    <NativeSelect id="s-capmode" value={input.caption?.style ?? STYLE_PRESETS[basedOn].caption.style} onChange={(e) => set({ caption: { ...input.caption, style: e.target.value as "phrase" | "word" | "classic" } })}>
                      <option value="phrase">Phrase with highlighted word</option>
                      <option value="word">One word at a time</option>
                      <option value="classic">Classic subtitles</option>
                    </NativeSelect>
                  </Field>
                </div>
                <CaptionDesigner look={look} onChange={(l) => set({ caption: styleCaptionFromLook(l, input.caption) })} styleId={preview.id} preset={captionBase} captionStyle={input.caption?.style ?? STYLE_PRESETS[basedOn].caption.style} language="tr" format="9:16" />
              </section>

              <details className="panel p-5">
                <summary className="cursor-pointer text-[14px] font-semibold">Motion, transitions and texture</summary>
                <div className="mt-4 space-y-4">
                  <Field label="Camera moves, in order">
                    <div className="flex flex-wrap gap-1.5">
                      {MOTIONS.map((m) => {
                        const list = (input.motion ?? preview.motionDefaults) as Motion[];
                        const on = list.includes(m);
                        return <button key={m} type="button" aria-pressed={on} onClick={() => { const next = on ? list.filter((x) => x !== m) : [...list, m]; if (next.length) set({ motion: next }); }} className={cn("rounded-lg border px-2.5 py-1 text-[12px]", on ? "border-primary bg-primary/15 text-lilac" : "border-border text-muted-foreground")}>{m}</button>;
                      })}
                    </div>
                  </Field>
                  <div className="grid gap-4 md:grid-cols-3">
                    <Field label={`Motion strength · ${preview.motionIntensity.toFixed(2)}`}><input type="range" aria-label="Motion strength" min={0.5} max={1.5} step={0.05} value={preview.motionIntensity} onChange={(e) => set({ motionIntensity: Number(e.target.value) })} className="w-full accent-[var(--primary)]" /></Field>
                    <Field label="Transition" htmlFor="s-tr">
                      <NativeSelect id="s-tr" value={preview.transition.kind} onChange={(e) => set({ transition: { ...input.transition, kind: e.target.value as (typeof TRANSITIONS)[number] } })}>{TRANSITIONS.map((t) => <option key={t} value={t}>{t}</option>)}</NativeSelect>
                    </Field>
                    <Field label={`Transition length · ${preview.transition.frames} frames`}><input type="range" aria-label="Transition length" min={0} max={30} step={1} value={preview.transition.frames} onChange={(e) => set({ transition: { ...input.transition, frames: Number(e.target.value) } })} className="w-full accent-[var(--primary)]" /></Field>
                    <Field label={`Film grain · ${Math.round(preview.texture.grain * 100)}%`}><input type="range" aria-label="Film grain" min={0} max={1} step={0.05} value={preview.texture.grain} onChange={(e) => set({ texture: { ...input.texture, grain: Number(e.target.value) } })} className="w-full accent-[var(--primary)]" /></Field>
                    <Field label={`Paper texture · ${Math.round(preview.texture.paper * 100)}%`}><input type="range" aria-label="Paper texture" min={0} max={1} step={0.05} value={preview.texture.paper} onChange={(e) => set({ texture: { ...input.texture, paper: Number(e.target.value) } })} className="w-full accent-[var(--primary)]" /></Field>
                  </div>
                </div>
              </details>
            </>
          ) : null}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-6 xl:self-start" aria-label="Preview">
          <div className="panel space-y-3 p-4">
            <div className="flex items-baseline justify-between"><span className="eyebrow">Preview</span><span className="text-[11px] text-muted-foreground">placeholder art · free</span></div>
            <div className="grid grid-cols-3 gap-2">
              {PROMPTS.map((p, i) => <ArtPreview key={p} style={preview.id} preset={preview} seed={30 + i} prompt={p} width={180} height={320} className="aspect-[9/16] w-full rounded-lg border border-border object-cover" />)}
            </div>
            <details className="text-[12px] text-muted-foreground">
              <summary className="cursor-pointer text-foreground/80">What the image model receives for one scene</summary>
              <p className="mt-2 leading-relaxed">{samplePrompt.prompt}.</p>
              <p className="mt-2 leading-relaxed"><span className="text-foreground/70">Avoid:</span> {samplePrompt.negative}.</p>
            </details>
          </div>
          {result.issues.length && touched ? <ErrorNote className="whitespace-pre-line">{`To save, fix:\n${result.issues.join("\n")}`}</ErrorNote> : null}
          {result.warnings.map((w) => <Note key={w} tone="warn">{w}</Note>)}
          {id && usage?.projects ? <Note>Used by {usage.projects} project{usage.projects > 1 ? "s" : ""}. Changing the prompt or palette marks their illustrations out of date; nothing regenerates or is billed until you approve a run there.</Note> : null}
          {error ? <ErrorNote className="whitespace-pre-line">{error}</ErrorNote> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={save} disabled={!result.preset || busy === "save"}>{busy === "save" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Save data-icon="inline-start" />} {id ? "Save changes" : "Add to library"}</Button>
            {result.preset ? <Button variant="ghost" onClick={() => downloadJson(`${result.preset!.id}.kumquat-style.json`, styleToJson(result.preset!))}><Download data-icon="inline-start" /> Export JSON</Button> : null}
            {id ? <Button variant="ghost" onClick={remove} disabled={busy === "delete"}><Trash2 data-icon="inline-start" /> Delete</Button> : null}
            <Link href="/styles" className={buttonVariants({ variant: "ghost" })}>Cancel</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
