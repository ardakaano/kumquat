"use client";

import { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ArtPreview } from "@/components/common/ArtPreview";
import { Field, Segmented } from "@/components/common/ui";
import { loadFonts } from "@/remotion/fonts";
import { cn } from "@/lib/utils";
import { captionBoxCss, captionTextCss } from "@/shared/caption-css";
import { FONTS, fontOf, snapWeight } from "@/shared/fonts";
import { CAPTION_SIZE_RATIO, applyCase, getPreset, resolveCaptionStyle, textCaseOf, type StylePreset } from "@/shared/styles";
import { CAPTION_FONTS, type CaptionFont, type CaptionLook, type CaptionSize, type CaptionStyle, type Format, type Language, type TextCase } from "@/shared/types";

const SAMPLE: Record<Language, string> = {
  tr: "İstanbul'da ışık, matbaanın sesiyle yayıldı",
  en: "The printing press quietly changed the world",
};
const CASES: { value: TextCase; label: string }[] = [
  { value: "as-written", label: "As written" },
  { value: "upper", label: "ALL CAPS" },
  { value: "lower", label: "all lower" },
  { value: "title", label: "Title Case" },
];
const SIZES: { value: CaptionSize; label: string }[] = [
  { value: "s", label: "S" },
  { value: "m", label: "M" },
  { value: "l", label: "L" },
  { value: "xl", label: "XL" },
];
const WEIGHT_LABEL: Record<number, string> = { 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" };

function nearestSize(ratio: number): CaptionSize {
  return (Object.entries(CAPTION_SIZE_RATIO) as [CaptionSize, number][]).reduce((a, b) => (Math.abs(b[1] - ratio) < Math.abs(a[1] - ratio) ? b : a))[0];
}

export function ColourInput({ label, value, onChange, swatches }: { label: string; value: string; onChange: (v: string) => void; swatches: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <label className="relative size-8 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-border" style={{ background: value }} title={value}>
        <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </label>
      {[...new Set(swatches)].map((c) => (
        <button key={c} type="button" aria-label={`${label}: ${c}`} onClick={() => onChange(c)} className={cn("size-5 rounded-full border", c.toUpperCase() === value.toUpperCase() ? "border-primary ring-1 ring-primary" : "border-border")} style={{ background: c }} />
      ))}
      <span className="font-mono text-[10.5px] text-muted-foreground">{value}</span>
    </div>
  );
}

/** Pick the caption font, case, colours, background and size, with a live preview that uses the renderer's CSS. */
export function CaptionDesigner({
  look,
  onChange,
  styleId,
  preset,
  captionStyle,
  language,
  format,
}: {
  look: CaptionLook;
  onChange: (look: CaptionLook) => void;
  styleId: string;
  preset?: StylePreset;
  captionStyle: CaptionStyle;
  language: Language;
  format: Format;
}) {
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    let alive = true;
    loadFonts(window.location.origin)
      .catch(() => undefined)
      .finally(() => alive && setFontsReady(true));
    return () => {
      alive = false;
    };
  }, []);

  const p = preset ?? getPreset(styleId);
  const mode: CaptionStyle = captionStyle === "off" ? "auto" : captionStyle;
  const t = useMemo(() => resolveCaptionStyle(mode, styleId, look, p)!, [mode, styleId, look, p]);
  const font: CaptionFont = t.font === "sans" ? "inter" : t.font;
  const textCase = textCaseOf(t);
  const set = (patch: Partial<CaptionLook>) => onChange({ ...look, ...patch });
  const swatches = [p.palette.paper, p.palette.ink, p.palette.accent, p.palette.accent2, "#FFFFFF", "#000000"];
  const boxed = Boolean(t.plate);
  const effect = t.effect ?? (boxed ? "none" : "shadow");
  const custom = Object.keys(look).length > 0;

  // preview geometry mirrors the renderer
  const W = format === "9:16" ? 216 : 384;
  const H = format === "9:16" ? 384 : 216;
  const base = Math.min(W, H);
  const size = base * t.sizeRatio * (t.style === "word" ? 1.35 : t.style === "classic" ? 0.92 : 1);
  const bottom = H >= W ? H * (t.position === "center-low" ? 0.3 : 0.2) : H * 0.1;
  const words = SAMPLE[language].split(" ");
  const text = captionTextCss(t, size);

  return (
    <div className="@container"><div className="grid gap-5 @3xl:grid-cols-[auto_minmax(0,1fr)]">
      <div className="space-y-2">
        <div className="relative overflow-hidden rounded-xl border border-border" style={{ width: W, height: H }} aria-label="Caption preview" role="img">
          <ArtPreview style={styleId} preset={p} seed={21} prompt="a printer in a workshop with a heavy wooden press" width={W} height={H} className="absolute inset-0 size-full object-cover" />
          {captionStyle === "off" ? (
            <div className="absolute inset-x-0 bottom-3 text-center text-[11px] text-white/80">Captions are off</div>
          ) : (
            <div className="absolute inset-x-0 flex justify-center" style={{ bottom, opacity: fontsReady ? 1 : 0.4 }}>
              {t.style === "word" ? (
                <div style={{ ...text, ...captionBoxCss(t, size, "word") }}>{applyCase(words[1] ?? words[0], textCase, language)}</div>
              ) : (
                <div style={{ ...text, ...captionBoxCss(t, size, "phrase"), maxWidth: W * 0.84, textWrap: "balance" }}>
                  {words.map((w, i) => (
                    <span key={i} style={{ color: t.style !== "classic" && i === 1 ? t.highlight : t.color }}>
                      {applyCase(w, textCase, language)}
                      {i < words.length - 1 ? " " : ""}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <p className="max-w-[384px] text-[11px] text-muted-foreground">Preview with placeholder art. The video uses exactly these settings.</p>
      </div>

      <div className="min-w-0 space-y-4">
        <Field label="Font">
          <div role="radiogroup" aria-label="Caption font" className="grid grid-cols-2 gap-2 @md:grid-cols-4">
            {CAPTION_FONTS.map((id) => {
              const f = FONTS[id];
              const on = id === font;
              return (
                <button key={id} type="button" role="radio" aria-checked={on} aria-label={f.label} title={f.note} onClick={() => set({ font: id, weight: look.weight ? snapWeight(id, look.weight) : undefined })} className={cn("rounded-xl border px-2.5 py-2 text-left transition-colors", on ? "border-primary bg-primary/10" : "border-border bg-background hover:border-primary/50")}>
                  <div className="truncate text-[17px] leading-tight" style={{ fontFamily: f.stack, fontWeight: snapWeight(id, 600) }}>{language === "tr" ? "Ağır İş" : "Aa Bb"}</div>
                  <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground">{f.label}</div>
                </button>
              );
            })}
          </div>
        </Field>

        <div className="grid gap-4 @xl:grid-cols-2">
          <Field label="Letter case">
            <Segmented label="Letter case" className="flex-wrap" value={textCase} onChange={(v) => set({ textCase: v })} options={CASES} />
          </Field>
          <Field label="Size">
            <Segmented label="Caption size" value={look.size ?? nearestSize(t.sizeRatio)} onChange={(v) => set({ size: v })} options={SIZES} />
          </Field>
        </div>
        {font === "bebas" && textCase !== "upper" ? <p className="text-[11.5px] text-muted-foreground">Bebas Neue only has capital letters, so it always reads as ALL CAPS.</p> : null}

        {fontOf(font).weights.length > 1 ? (
          <Field label="Weight">
            <Segmented label="Caption weight" className="flex-wrap" value={String(snapWeight(font, t.weight))} onChange={(v) => set({ weight: Number(v) })} options={fontOf(font).weights.filter((w) => w !== 500 && w !== 800).map((w) => ({ value: String(w), label: WEIGHT_LABEL[w] ?? String(w) }))} />
          </Field>
        ) : null}

        <div className="grid gap-4 @xl:grid-cols-2">
          <Field label="Text colour"><ColourInput label="Text colour" value={t.color} onChange={(v) => set({ color: v })} swatches={swatches} /></Field>
          {t.style !== "classic" ? <Field label="Highlight (spoken word)"><ColourInput label="Highlight colour" value={t.highlight} onChange={(v) => set({ highlight: v })} swatches={swatches} /></Field> : null}
        </div>

        <Field label="Background">
          <div className="space-y-3">
            <Segmented label="Caption background" value={boxed ? "box" : "none"} onChange={(v) => set(v === "box" ? { background: "box", plate: look.plate ?? p.caption.plate ?? p.palette.ink } : { background: "none" })} options={[{ value: "box", label: "Box behind text" }, { value: "none", label: "No box" }]} />
            {boxed ? (
              <div className="flex flex-wrap items-center gap-4">
                <ColourInput label="Box colour" value={t.plate ?? "#000000"} onChange={(v) => set({ background: "box", plate: v })} swatches={swatches} />
                <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
                  Opacity
                  <input type="range" aria-label="Box opacity" min={0.2} max={1} step={0.05} value={t.plateOpacity} onChange={(e) => set({ plateOpacity: Number(e.target.value) })} className="w-28 accent-[var(--primary)]" />
                  <span className="w-8 tabular-nums">{Math.round(t.plateOpacity * 100)}%</span>
                </label>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-4">
                <Segmented label="Readability effect" className="flex-wrap" value={effect} onChange={(v) => set({ effect: v })} options={[{ value: "shadow", label: "Shadow" }, { value: "outline", label: "Outline" }, { value: "none", label: "None" }]} />
                {effect === "outline" ? <ColourInput label="Outline colour" value={t.outlineColor ?? "#000000"} onChange={(v) => set({ outlineColor: v })} swatches={swatches} /> : null}
              </div>
            )}
            {!boxed && effect === "none" ? <p className="text-[11.5px] text-warning">Without a box or an effect, captions can be hard to read on busy images.</p> : null}
          </div>
        </Field>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <Field label="Position">
            <Segmented label="Caption position" value={t.position} onChange={(v) => set({ position: v })} options={[{ value: "lower-third", label: "Lower third" }, { value: "center-low", label: "Higher" }]} />
          </Field>
          <Button type="button" variant="ghost" size="sm" disabled={!custom} onClick={() => onChange({})}>
            <RotateCcw data-icon="inline-start" /> Use the style&apos;s design
          </Button>
        </div>
      </div>
    </div>
    </div>
  );
}
