import type { WordTiming } from "./types";

export interface Phrase {
  startMs: number;
  endMs: number;
  words: WordTiming[];
  text: string;
}

export interface PhraseOptions {
  maxWords?: number;
  maxChars?: number;
  maxGapMs?: number;
  maxDurationMs?: number;
  holdMs?: number;
}

const HARD_BREAK = /[.!?…;:]["')\]»”]*$/;
const SOFT_BREAK = /,["')\]»”]*$/;

export function groupPhrases(words: WordTiming[], opts: PhraseOptions = {}): Phrase[] {
  const maxWords = opts.maxWords ?? 5;
  const maxChars = opts.maxChars ?? 30;
  const maxGap = opts.maxGapMs ?? 450;
  const maxDur = opts.maxDurationMs ?? 3200;
  const hold = opts.holdMs ?? 350;

  const phrases: WordTiming[][] = [];
  let cur: WordTiming[] = [];
  const chars = (ws: WordTiming[]) => ws.map((w) => w.text).join(" ").length;

  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev) {
      const gap = w.startMs - prev.endMs;
      const tooLong = cur.length >= maxWords || chars(cur) + 1 + w.text.length > maxChars;
      const tooSlow = w.endMs - cur[0].startMs > maxDur;
      const hard = HARD_BREAK.test(prev.text);
      const soft = SOFT_BREAK.test(prev.text) && cur.length >= 3;
      if (gap > maxGap || tooLong || tooSlow || hard || soft) {
        phrases.push(cur);
        cur = [];
      }
    }
    cur.push(w);
  }
  if (cur.length) phrases.push(cur);

  return phrases.map((ws, i) => {
    const next = phrases[i + 1];
    const endMs = Math.min(next ? next[0].startMs : Infinity, ws[ws.length - 1].endMs + hold);
    return {
      startMs: ws[0].startMs,
      endMs: Math.max(endMs, ws[ws.length - 1].endMs),
      words: ws,
      text: ws.map((w) => w.text).join(" "),
    };
  });
}

export function formatSrtTime(ms: number): string {
  const t = Math.max(0, Math.round(ms));
  const h = Math.floor(t / 3600000);
  const m = Math.floor((t % 3600000) / 60000);
  const s = Math.floor((t % 60000) / 1000);
  const r = t % 1000;
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}

function wrapTwoLines(text: string, limit = 34): string {
  if (text.length <= limit) return text;
  const words = text.split(" ");
  let best = text;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const diff = Math.abs(a.length - b.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = `${a}\n${b}`;
    }
  }
  return best;
}

export function toSRT(words: WordTiming[]): string {
  const phrases = groupPhrases(words, { maxWords: 7, maxChars: 60, maxDurationMs: 4200, holdMs: 250 });
  return (
    phrases
      .map((p, i) => `${i + 1}\n${formatSrtTime(p.startMs)} --> ${formatSrtTime(p.endMs)}\n${wrapTwoLines(p.text)}\n`)
      .join("\n") 
  );
}

export function parseSrt(srt: string): { startMs: number; endMs: number; text: string }[] {
  const out: { startMs: number; endMs: number; text: string }[] = [];
  const toMs = (t: string) => {
    const m = t.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return NaN;
    return +m[1] * 3600000 + +m[2] * 60000 + +m[3] * 1000 + +m[4].padEnd(3, "0").slice(0, 3);
  };
  for (const block of srt.replace(/\r/g, "").trim().split(/\n\n+/)) {
    const lines = block.split("\n");
    const timeLine = lines.find((l) => l.includes("-->"));
    if (!timeLine) continue;
    const [a, b] = timeLine.split("-->");
    out.push({ startMs: toMs(a), endMs: toMs(b), text: lines.slice(lines.indexOf(timeLine) + 1).join(" ") });
  }
  return out;
}

/** Spread words across [startMs,endMs] weighted by length, with extra weight after punctuation. */
export function approximateWordTimings(
  tokens: string[],
  startMs: number,
  endMs: number,
): WordTiming[] {
  if (!tokens.length) return [];
  const weights = tokens.map((t) => {
    const letters = t.replace(/[^\p{L}\p{N}]/gu, "").length || 1;
    const pause = HARD_BREAK.test(t) ? 3.2 : SOFT_BREAK.test(t) ? 1.6 : 0;
    return { speak: letters + 1.2, pause };
  });
  const total = weights.reduce((a, w) => a + w.speak + w.pause, 0);
  const span = endMs - startMs;
  const out: WordTiming[] = [];
  let cursor = startMs;
  tokens.forEach((text, i) => {
    const speakMs = (weights[i].speak / total) * span;
    const pauseMs = (weights[i].pause / total) * span;
    out.push({ text, startMs: Math.round(cursor), endMs: Math.round(cursor + speakMs), approx: true });
    cursor += speakMs + pauseMs;
  });
  if (out.length) out[out.length - 1].endMs = Math.min(endMs, Math.max(out[out.length - 1].endMs, endMs - 120));
  return out;
}
