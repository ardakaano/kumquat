"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Pause, Play, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useApi } from "@/components/common/api";
import { Note, Spinner } from "@/components/common/ui";
import { languageMismatch } from "@/shared/language";
import { cn } from "@/lib/utils";
import type { Language } from "@/shared/types";

const LANGS: { id: Language; label: string; hint: string }[] = [
  { id: "en", label: "English", hint: "Narration, captions and the script are English." },
  { id: "tr", label: "Türkçe", hint: "Anlatım, altyazı ve metin Türkçe." },
];

/** The content language is never assumed: a suggestion is shown, but only a click confirms it. */
export function LanguageConfirm({ value, confirmed, onConfirm, sampleText }: { value: Language; confirmed: boolean; onConfirm: (l: Language) => void; sampleText?: string }) {
  const warning = confirmed && sampleText ? languageMismatch(sampleText, value) : null;
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Content language" className="grid gap-3 sm:grid-cols-2">
        {LANGS.map((l) => {
          const on = confirmed && value === l.id;
          const suggested = !confirmed && value === l.id;
          return (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onConfirm(l.id)}
              className={cn("rounded-2xl border p-4 text-left transition-colors", on ? "border-primary bg-primary/10" : suggested ? "border-dashed border-primary/60 bg-background" : "border-border bg-background hover:border-primary/50")}
            >
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-semibold">{l.label}</span>
                {on ? <span className="inline-flex items-center gap-1 text-[11.5px] text-success"><Check className="size-3.5" /> Confirmed</span> : suggested ? <span className="text-[11px] text-lilac">Suggested · click to confirm</span> : null}
              </div>
              <p className="mt-1 text-[12px] text-muted-foreground">{l.hint}</p>
            </button>
          );
        })}
      </div>
      {!confirmed ? <p className="text-[12px] text-warning">Choose the language to continue. Nothing is assumed.</p> : null}
      {warning ? <Note tone="warn">{warning}</Note> : null}
    </div>
  );
}

interface Voice {
  id: string;
  label: string;
  language?: string;
  preview?: string;
}

/** Pick a voice, listen to it, and confirm. Selecting a different voice withdraws the confirmation. */
export function VoicePicker({
  language,
  demo,
  voiceId,
  confirmed,
  onSelect,
  onConfirm,
}: {
  language: Language;
  demo: boolean;
  voiceId: string;
  confirmed: boolean;
  onSelect: (id: string, label: string) => void;
  onConfirm: (confirmed: boolean) => void;
}) {
  const { data, loading } = useApi<{ voices: Voice[]; note?: string }>(`/api/voices?language=${language}&demo=${demo ? 1 : 0}`);
  const [query, setQuery] = useState("");
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const voices = useMemo(() => data?.voices ?? [], [data]);
  const shown = useMemo(() => voices.filter((v) => v.label.toLowerCase().includes(query.trim().toLowerCase())), [voices, query]);
  const selected = voices.find((v) => v.id === voiceId);

  useEffect(() => {
    const a = new Audio();
    a.addEventListener("ended", () => setPlaying(null));
    a.addEventListener("pause", () => setPlaying(null));
    audio.current = a;
    return () => {
      a.pause();
      audio.current = null;
    };
  }, []);

  const toggle = (v: Voice) => {
    const a = audio.current;
    if (!a || !v.preview) return;
    if (playing === v.id) {
      a.pause();
      return;
    }
    a.src = v.preview;
    void a.play().then(() => setPlaying(v.id)).catch(() => setPlaying(null));
  };

  const tagged = selected?.language?.toLowerCase();
  const mismatch = selected && tagged && !tagged.startsWith(language) ? `This voice is tagged “${selected.language}”. The v4 models are multilingual and can speak ${language === "tr" ? "Turkish" : "English"}, but the accent can differ. Listen before confirming.` : null;

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search voices" aria-label="Search voices" className="h-8 pl-8 text-[12.5px]" />
      </div>
      <div role="radiogroup" aria-label="Narration voice" className="max-h-[300px] space-y-1.5 overflow-y-auto rounded-xl border border-border bg-background p-2">
        {loading && !data ? <div className="flex items-center gap-2 p-3 text-[12.5px] text-muted-foreground"><Spinner /> Loading voices…</div> : null}
        {!loading && !shown.length ? <p className="p-3 text-[12.5px] text-muted-foreground">{data?.note ?? "No voices found."}</p> : null}
        {shown.map((v) => {
          const on = v.id === voiceId;
          return (
            <div key={v.id} className={cn("flex items-center gap-2 rounded-lg border px-2.5 py-1.5", on ? "border-primary bg-primary/10" : "border-transparent hover:bg-panel")}>
              <button type="button" role="radio" aria-checked={on} onClick={() => onSelect(v.id, v.label)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                <span className={cn("grid size-4 shrink-0 place-items-center rounded-full border", on ? "border-primary bg-primary" : "border-muted-foreground/50")}>{on ? <Check className="size-2.5 text-primary-foreground" strokeWidth={3} /> : null}</span>
                <span className="truncate text-[13px]">{v.label}</span>
                {v.language ? <span className="shrink-0 rounded border border-border px-1 font-mono text-[9.5px] uppercase text-muted-foreground">{v.language}</span> : null}
              </button>
              {v.preview ? (
                <Button type="button" variant="ghost" size="icon-xs" aria-label={playing === v.id ? `Stop ${v.label}` : `Listen to ${v.label}`} onClick={() => toggle(v)}>
                  {playing === v.id ? <Pause /> : <Play />}
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>
      {mismatch ? <Note tone="warn">{mismatch}</Note> : null}
      <div className="flex flex-wrap items-center gap-3">
        {confirmed && selected ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-[13px] text-success"><Check className="size-4" /> Voice confirmed: {selected.label}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => onConfirm(false)}>Change</Button>
          </>
        ) : (
          <>
            <Button type="button" disabled={!selected} onClick={() => onConfirm(true)}>Use this voice{selected ? `: ${selected.label}` : ""}</Button>
            <span className="text-[12px] text-warning">{selected ? "Press the button to confirm. Nothing is assumed." : "Choose a voice and confirm it to continue."}</span>
          </>
        )}
      </div>
    </div>
  );
}
