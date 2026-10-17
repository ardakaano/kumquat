import type { Language } from "./types";

export function fastHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/**
 * Normalisation never changes words. It unifies line endings and Unicode form, drops invisible
 * characters, trims trailing blanks and collapses runs of 3+ blank lines.
 */
export function normalizeScript(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/[\u200B\u2060\uFEFF]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type TagKind = "expressive" | "cue";

export interface ScriptTag {
  kind: TagKind;
  raw: string;
  name: string;
  start: number;
  end: number;
  line: number;
}

const CUE_NAMES = ["NARRATOR", "VOICEOVER", "VOICE OVER", "VO", "HOST", "SPEAKER", "ANLATICI", "SPİKER", "SES"];
const BRACKET_TAG = /\[\s*(\p{L}[\p{L}\p{M}' -]{0,40}?)\s*\]/gu;
const COLON_CUE = /^(?:NARRATOR|VOICEOVER|VOICE OVER|VO|HOST|SPEAKER(?:[ ]?\d+)?|ANLATICI|SPİKER|SES)[ ]*:[ ]*/gmu;

function isCueName(name: string) {
  const up = name.trim().toUpperCase();
  return name === name.toUpperCase() && CUE_NAMES.some((c) => up === c || up.startsWith(`${c} `));
}

export function findTags(text: string): ScriptTag[] {
  const tags: ScriptTag[] = [];
  const lineOf = (pos: number) => text.slice(0, pos).split("\n").length;
  for (const m of text.matchAll(BRACKET_TAG)) {
    const start = m.index ?? 0;
    tags.push({
      kind: isCueName(m[1]) ? "cue" : "expressive",
      raw: m[0],
      name: m[1].trim(),
      start,
      end: start + m[0].length,
      line: lineOf(start),
    });
  }
  for (const m of text.matchAll(COLON_CUE)) {
    const start = m.index ?? 0;
    tags.push({
      kind: "cue",
      raw: m[0].trimEnd(),
      name: m[0].replace(/[: ]+$/, ""),
      start,
      end: start + m[0].length,
      line: lineOf(start),
    });
  }
  return tags.sort((a, b) => a.start - b.start);
}

/** Text as it is spoken: control tags and speaker cues removed, whitespace tidied. */
export function spokenText(text: string, opts: { keepExpressive?: boolean } = {}): string {
  const tags = findTags(text).filter((t) => !(opts.keepExpressive && t.kind === "expressive"));
  let out = "";
  let cursor = 0;
  for (const t of tags) {
    if (t.start < cursor) continue;
    out += text.slice(cursor, t.start);
    cursor = t.end;
  }
  out += text.slice(cursor);
  return out.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
}

export function wordTokens(text: string): string[] {
  return spokenText(text).split(/\s+/).filter(Boolean);
}

export function countWords(text: string): number {
  return wordTokens(text).length;
}

export function wpmFor(language: Language, wpm: { tr: number; en: number }) {
  return language === "tr" ? wpm.tr : wpm.en;
}

export function estimateSpeakingMs(text: string, wpm: number): number {
  const words = countWords(text);
  if (!words) return 0;
  const sentences = (spokenText(text).match(/[.!?…]+(\s|$)/g) ?? []).length;
  return Math.round((words / wpm) * 60000 + sentences * 180);
}

export function targetWordsFor(seconds: number, wpm: number) {
  return Math.round((seconds / 60) * wpm);
}

interface Unit {
  start: number;
  end: number;
  words: number;
  paragraphBefore: boolean;
}

/** Same-length copy with control tags/cues masked as capitals, so ICU treats "[whispers] Word" as a sentence start. */
function maskControl(text: string): string {
  const chars = text.split("");
  for (const t of findTags(text)) for (let i = t.start; i < t.end; i++) chars[i] = /\s/.test(chars[i]) ? chars[i] : "X";
  return chars.join("");
}

function sentenceUnits(text: string, language: Language): Unit[] {
  const seg = new Intl.Segmenter(language === "tr" ? "tr" : "en", { granularity: "sentence" });
  const units: Unit[] = [];
  for (const s of seg.segment(maskControl(text))) {
    const raw = s.segment;
    const lead = raw.length - raw.trimStart().length;
    const trimmedLength = raw.trim().length;
    if (!trimmedLength) continue;
    const start = s.index + lead;
    const end = start + trimmedLength;
    const trimmed = text.slice(start, end);
    const before = text.slice(Math.max(0, start - 3), start);
    units.push({ start, end, words: countWords(trimmed), paragraphBefore: /\n\s*\n\s*$/.test(before) });
  }
  return units;
}

function splitLongUnit(text: string, unit: Unit, maxWords: number): Unit[] {
  if (unit.words <= maxWords) return [unit];
  const wordsIn = (a: number, b: number) => countWords(text.slice(a, b));
  const slice = text.slice(unit.start, unit.end);
  const cuts = [...slice.matchAll(/[,;:—–]\s+/g)].map((m) => unit.start + (m.index ?? 0) + m[0].length);

  const ranges: [number, number][] = [];
  let pieceStart = unit.start;
  for (const cut of cuts) {
    if (wordsIn(pieceStart, cut) >= maxWords * 0.55) {
      ranges.push([pieceStart, text.slice(0, cut).trimEnd().length]);
      pieceStart = cut;
    }
  }
  ranges.push([pieceStart, unit.end]);
  if (ranges.length > 1 && wordsIn(...ranges[ranges.length - 1]) < 4) {
    const last = ranges.pop() as [number, number];
    ranges[ranges.length - 1][1] = last[1];
  }

  const out: Unit[] = [];
  for (const [a, b] of ranges) {
    const words = wordsIn(a, b);
    if (words <= maxWords * 1.4) {
      out.push({ start: a, end: b, words, paragraphBefore: false });
      continue;
    }
    const spans = [...text.slice(a, b).matchAll(/\S+/g)];
    const chunks = Math.ceil(words / maxWords);
    const per = Math.ceil(spans.length / chunks);
    for (let i = 0; i < spans.length; i += per) {
      const first = spans[i];
      const last = spans[Math.min(i + per, spans.length) - 1];
      const s = a + (first.index ?? 0);
      const e = a + (last.index ?? 0) + last[0].length;
      out.push({ start: s, end: e, words: wordsIn(s, e), paragraphBefore: false });
    }
  }
  if (out.length) out[0].paragraphBefore = unit.paragraphBefore;
  return out;
}

export interface SceneDraft {
  text: string;
  words: number;
  estMs: number;
}

export interface SegmentOptions {
  language: Language;
  wpm: number;
  minSceneSec?: number;
  maxSceneSec?: number;
  idealSceneSec?: number;
}

/**
 * Splits a script into scenes without changing a single character of spoken text: every scene is an
 * exact slice of the normalised script, cut only at sentence, clause or word boundaries.
 */
export function segmentScript(script: string, opts: SegmentOptions): SceneDraft[] {
  const text = normalizeScript(script);
  if (!text) return [];
  const minSec = opts.minSceneSec ?? 2.4;
  const maxSec = opts.maxSceneSec ?? 9;
  const maxWords = Math.max(8, Math.round((maxSec / 60) * opts.wpm));
  const totalMs = estimateSpeakingMs(text, opts.wpm);
  const count = Math.min(16, Math.max(1, Math.round(totalMs / 1000 / (opts.idealSceneSec ?? 5.2))));
  const idealMs = Math.min(maxSec * 1000, Math.max(minSec * 1000 + 600, totalMs / count));
  const minMs = minSec * 1000;

  const base = sentenceUnits(text, opts.language);
  const units = base.flatMap((u) => splitLongUnit(text, u, maxWords));
  if (!units.length) return [];

  const ms = (a: number, b: number) => estimateSpeakingMs(text.slice(a, b), opts.wpm);
  const groups: { start: number; end: number }[] = [];
  let cur: { start: number; end: number } | null = null;
  for (const u of units) {
    if (!cur) {
      cur = { start: u.start, end: u.end };
      continue;
    }
    const curMs = ms(cur.start, cur.end);
    const nextMs = ms(cur.start, u.end);
    const flush =
      (u.paragraphBefore && curMs >= idealMs * 0.7) ||
      (curMs >= idealMs * 0.85 && nextMs > idealMs * 1.05) ||
      nextMs > idealMs * 1.3;
    if (flush) {
      groups.push(cur);
      cur = { start: u.start, end: u.end };
    } else {
      cur.end = u.end;
    }
  }
  if (cur) groups.push(cur);

  for (let i = groups.length - 1; i > 0; i--) {
    if (ms(groups[i].start, groups[i].end) < minMs) {
      groups[i - 1].end = groups[i].end;
      groups.splice(i, 1);
    }
  }
  if (groups.length > 1 && ms(groups[0].start, groups[0].end) < minMs) {
    groups[1].start = groups[0].start;
    groups.shift();
  }

  return groups.map((g) => {
    const slice = text.slice(g.start, g.end);
    return { text: slice, words: countWords(slice), estMs: estimateSpeakingMs(slice, opts.wpm) };
  });
}

export interface VerbatimReport {
  ok: boolean;
  inputWords: number;
  sceneWords: number;
  firstMismatch: { index: number; expected: string | null; actual: string | null } | null;
  identifiedControl: { kind: TagKind; raw: string }[];
}

/** Proves the spoken words in `scenes` equal the spoken words of `input` (control tags excluded). */
export function verifyVerbatim(input: string, sceneTexts: string[]): VerbatimReport {
  const expected = wordTokens(normalizeScript(input));
  const actual = sceneTexts.flatMap((t) => wordTokens(t));
  let mismatch: VerbatimReport["firstMismatch"] = null;
  const n = Math.max(expected.length, actual.length);
  for (let i = 0; i < n; i++) {
    if (expected[i] !== actual[i]) {
      mismatch = { index: i, expected: expected[i] ?? null, actual: actual[i] ?? null };
      break;
    }
  }
  return {
    ok: mismatch === null,
    inputWords: expected.length,
    sceneWords: actual.length,
    firstMismatch: mismatch,
    identifiedControl: findTags(normalizeScript(input)).map((t) => ({ kind: t.kind, raw: t.raw })),
  };
}

export interface TagWarning {
  tag: string;
  line: number;
  message: string;
}

export function tagWarnings(text: string, modelSupportsTags: boolean, modelId: string): TagWarning[] {
  if (modelSupportsTags) return [];
  return findTags(normalizeScript(text))
    .filter((t) => t.kind === "expressive")
    .map((t) => ({
      tag: t.raw,
      line: t.line,
      message: `${t.raw} is not supported by ${modelId || "the selected voice model"}; it will be removed before synthesis and never spoken.`,
    }));
}

export function cleanSourceText(raw: string): string {
  return normalizeScript(
    raw
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1")
      .replace(/^#{1,6}[ \t]+/gm, "")
      .replace(/^[ \t]*[-*+][ \t]+/gm, "")
      .replace(/(\*\*|__|\*|_|`)/g, "")
      .replace(/https?:\/\/\S+/g, ""),
  );
}

/** Deterministic, AI-free narration draft: leading sentences of the source up to a word budget. */
export function extractiveDraft(source: string, language: Language, targetWords: number): string {
  const text = cleanSourceText(source);
  if (!text) return "";
  const seg = new Intl.Segmenter(language === "tr" ? "tr" : "en", { granularity: "sentence" });
  const out: string[] = [];
  let words = 0;
  for (const s of seg.segment(text)) {
    const t = s.segment.trim().replace(/\s+/g, " ");
    if (!t || countWords(t) < 4) continue;
    if (words + countWords(t) > targetWords * 1.1 && out.length) break;
    out.push(t);
    words += countWords(t);
    if (words >= targetWords) break;
  }
  return out.join(" ");
}

export function slugify(input: string, max = 40): string {
  const map: Record<string, string> = { ı: "i", İ: "i", ş: "s", Ş: "s", ğ: "g", Ğ: "g", ç: "c", Ç: "c", ö: "o", Ö: "o", ü: "u", Ü: "u" };
  return (
    input
      .replace(/[ışğçöüİŞĞÇÖÜ]/g, (c) => map[c] ?? c)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max)
      .replace(/-+$/g, "") || "video"
  );
}
