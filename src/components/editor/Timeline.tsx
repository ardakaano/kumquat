"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Note } from "@/components/common/ui";
import type { Bundle } from "@/components/common/types";
import { groupPhrases } from "@/shared/captions";
import { formatDuration } from "@/shared/format";
import { cn } from "@/lib/utils";

interface Wave {
  durationMs: number;
  peaks: number[];
}

export function Timeline({
  bundle,
  frame,
  fps,
  selectedSceneId,
  selectedWord,
  onSeekMs,
  onSelectWord,
  onNudge,
}: {
  bundle: Bundle;
  frame: number;
  fps: number;
  selectedSceneId: string | null;
  selectedWord: number | null;
  onSeekMs: (ms: number) => void;
  onSelectWord: (i: number | null) => void;
  onNudge: (index: number, patch: { startMs?: number; endMs?: number }) => void;
}) {
  const { project, scenes } = bundle;
  const audio = project.audio;
  const total = scenes.reduce((a, s) => a + s.durationMs, 0) || audio?.durationMs || 1;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(600);
  const [wave, setWave] = useState<Wave | null>(null);
  const dragging = useRef(false);
  const ms = (frame / fps) * 1000;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(240, Math.floor(el.clientWidth))));
    ro.observe(el);
    setWidth(Math.max(240, Math.floor(el.clientWidth)));
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    setWave(null);
    if (!audio?.waveformAssetId) return;
    fetch(`/api/projects/${project.id}/media/${audio.waveformAssetId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && j && setWave(j as Wave))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [audio?.waveformAssetId, project.id]);

  const H = 88;
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.floor(width * dpr);
    c.height = Math.floor(H * dpr);
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, H);
    const x = (t: number) => (t / total) * width;
    let cursor = 0;
    scenes.forEach((s, i) => {
      const x0 = x(cursor);
      const x1 = x(cursor + s.durationMs);
      g.fillStyle = s.id === selectedSceneId ? "rgba(154,128,245,0.22)" : i % 2 ? "rgba(255,255,255,0.025)" : "rgba(255,255,255,0.05)";
      g.fillRect(x0, 0, x1 - x0, H);
      g.fillStyle = "rgba(165,170,188,0.9)";
      g.font = "10px 'JetBrains Mono', ui-monospace, monospace";
      g.fillText(String(i + 1), x0 + 5, 12);
      cursor += s.durationMs;
    });
    if (wave) {
      const mid = H / 2 + 6;
      const n = wave.peaks.length;
      g.fillStyle = "rgba(177,158,255,0.85)";
      for (let i = 0; i < n; i++) {
        const px = (i / n) * width;
        const h = Math.max(1, wave.peaks[i] * (H - 28));
        g.fillRect(px, mid - h / 2, Math.max(1, width / n - 0.5), h);
      }
    } else {
      g.fillStyle = "rgba(165,170,188,0.5)";
      g.font = "11px Inter, sans-serif";
      g.fillText(audio ? "Loading waveform…" : "Waveform appears after narration is generated", 12, H / 2 + 8);
    }
    cursor = 0;
    g.strokeStyle = "rgba(245,243,247,0.35)";
    g.lineWidth = 1;
    scenes.forEach((s, i) => {
      cursor += s.durationMs;
      if (i < scenes.length - 1) {
        g.beginPath();
        g.moveTo(Math.round(x(cursor)) + 0.5, 0);
        g.lineTo(Math.round(x(cursor)) + 0.5, H);
        g.stroke();
      }
    });
    if (audio && selectedWord !== null && audio.words[selectedWord]) {
      const w = audio.words[selectedWord];
      g.fillStyle = "rgba(217,206,255,0.35)";
      g.fillRect(x(w.startMs), 0, Math.max(2, x(w.endMs) - x(w.startMs)), H);
    }
    const px = Math.min(width - 1, x(ms));
    g.fillStyle = "#F5F3F7";
    g.fillRect(px, 0, 2, H);
  }, [width, scenes, wave, ms, total, selectedSceneId, selectedWord, audio]);

  const seekFromEvent = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    onSeekMs(Math.max(0, Math.min(total - 1, ((e.clientX - r.left) / r.width) * total)));
  };

  const words = audio?.words ?? [];
  const phrases = useMemo(() => groupPhrases(words), [words]);
  const phraseIdx = Math.max(0, phrases.findIndex((p) => ms >= p.startMs && ms < p.endMs));
  const phrase = phrases[phraseIdx] ?? phrases[0];
  const firstWordIndex = phrase ? words.indexOf(phrase.words[0]) : 0;
  const sel = selectedWord !== null ? words[selectedWord] : null;

  return (
    <div className="space-y-2" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ width, height: H }}
        className="block w-full cursor-pointer rounded-xl border border-border bg-background"
        role="slider"
        aria-label="Timeline"
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(ms)}
        aria-valuetext={`${formatDuration(ms)} of ${formatDuration(total)}`}
        onPointerDown={(e) => {
          dragging.current = true;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          seekFromEvent(e);
        }}
        onPointerMove={(e) => dragging.current && seekFromEvent(e)}
        onPointerUp={() => (dragging.current = false)}
      />
      {audio?.approximateTiming ? (
        <Note tone="warn">
          Caption timing is approximate: {audio.timingSource === "scene-measured" ? "scene cuts are measured from real audio, but word positions inside each scene are estimated" : audio.timingSource === "transcript" ? "no word-level timing was available for this audio, so words are spread across the detected speech" : "alignment was unavailable"}. Select a word below and nudge it if a caption lands early or late.
        </Note>
      ) : null}
      {phrase ? (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Caption words">
          {phrase.words.map((w, i) => {
            const idx = firstWordIndex + i;
            const active = ms >= w.startMs && ms < w.endMs;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  onSelectWord(selectedWord === idx ? null : idx);
                  onSeekMs(w.startMs + 1);
                }}
                aria-pressed={selectedWord === idx}
                className={cn("rounded-md border px-2 py-1 text-[12px] transition-colors", selectedWord === idx ? "border-primary bg-primary/20 text-lilac" : active ? "border-lilac/50 bg-lilac/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
              >
                {w.text}
              </button>
            );
          })}
          <span className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
            <Button variant="ghost" size="icon-xs" aria-label="Previous caption" onClick={() => phrases[phraseIdx - 1] && onSeekMs(phrases[phraseIdx - 1].startMs + 1)}><ChevronLeft /></Button>
            caption {phraseIdx + 1}/{phrases.length}
            <Button variant="ghost" size="icon-xs" aria-label="Next caption" onClick={() => phrases[phraseIdx + 1] && onSeekMs(phrases[phraseIdx + 1].startMs + 1)}><ChevronRight /></Button>
          </span>
        </div>
      ) : null}
      {sel && selectedWord !== null ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-panel px-3 py-2 text-[12px]">
          <span className="font-medium">“{sel.text}”</span>
          <span className="font-mono text-muted-foreground">{(sel.startMs / 1000).toFixed(2)}s → {(sel.endMs / 1000).toFixed(2)}s</span>
          <span className="flex items-center gap-1">start
            <Button variant="outline" size="xs" onClick={() => onNudge(selectedWord, { startMs: sel.startMs - 50 })}>−50ms</Button>
            <Button variant="outline" size="xs" onClick={() => onNudge(selectedWord, { startMs: sel.startMs + 50 })}>+50ms</Button>
          </span>
          <span className="flex items-center gap-1">end
            <Button variant="outline" size="xs" onClick={() => onNudge(selectedWord, { endMs: sel.endMs - 50 })}>−50ms</Button>
            <Button variant="outline" size="xs" onClick={() => onNudge(selectedWord, { endMs: sel.endMs + 50 })}>+50ms</Button>
          </span>
        </div>
      ) : null}
    </div>
  );
}
