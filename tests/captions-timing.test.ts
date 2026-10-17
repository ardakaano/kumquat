import { describe, expect, it } from "vitest";
import { approximateWordTimings, formatSrtTime, groupPhrases, parseSrt, toSRT } from "@/shared/captions";
import { adjustSceneDuration, nudgeWord, reconcileScenes } from "@/shared/timing";
import type { WordTiming } from "@/shared/types";

const words = (spec: [string, number, number][]): WordTiming[] => spec.map(([text, startMs, endMs]) => ({ text, startMs, endMs }));

describe("captions", () => {
  it("formats SRT timestamps", () => {
    expect(formatSrtTime(3723456)).toBe("01:02:03,456");
    expect(formatSrtTime(-5)).toBe("00:00:00,000");
  });
  it("groups phrases on punctuation and length, covering every word once", () => {
    const w = words([
      ["Ideas", 0, 300], ["began", 320, 600], ["to", 620, 700], ["travel", 720, 1000], ["faster", 1020, 1300], ["than", 1320, 1500], ["armies.", 1520, 2000],
      ["Scholars", 2600, 3000], ["compared", 3020, 3400], ["notes.", 3420, 3800],
    ]);
    const phrases = groupPhrases(w);
    expect(phrases.flatMap((p) => p.words)).toEqual(w);
    expect(phrases.length).toBeGreaterThanOrEqual(3);
    for (const p of phrases) {
      expect(p.words.length).toBeLessThanOrEqual(5);
      expect(p.endMs).toBeGreaterThanOrEqual(p.words[p.words.length - 1].endMs);
    }
    for (let i = 1; i < phrases.length; i++) expect(phrases[i].startMs).toBeGreaterThanOrEqual(phrases[i - 1].startMs);
  });
  it("produces valid SRT that round-trips through the parser", () => {
    const w = words([["Hello", 0, 400], ["there,", 420, 800], ["world.", 900, 1500], ["Bye.", 2500, 2900]]);
    const srt = toSRT(w);
    expect(srt.startsWith("1\n00:00:00,000 --> ")).toBe(true);
    const cues = parseSrt(srt);
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues.map((c) => c.text).join(" ")).toBe("Hello there, world. Bye.");
    for (const c of cues) expect(c.endMs).toBeGreaterThan(c.startMs);
  });
  it("approximate timings are monotonic, flagged approximate and fill the span", () => {
    const toks = "The printing press did not just make books cheaper.".split(" ");
    const t = approximateWordTimings(toks, 500, 4500);
    expect(t).toHaveLength(toks.length);
    expect(t.every((x) => x.approx)).toBe(true);
    expect(t[0].startMs).toBeGreaterThanOrEqual(500);
    expect(t[t.length - 1].endMs).toBeLessThanOrEqual(4500);
    for (let i = 1; i < t.length; i++) {
      expect(t[i].startMs).toBeGreaterThanOrEqual(t[i - 1].endMs - 1);
      expect(t[i].endMs).toBeGreaterThan(t[i].startMs);
    }
  });
});

describe("timing", () => {
  const w = words([["a", 0, 300], ["b", 320, 600], ["c", 1000, 1300], ["d", 1320, 1600], ["e", 2400, 2800]]);
  it("places scene cuts in the pause between words and spans the whole audio", () => {
    const spans = reconcileScenes(["a b", "c d", "e"], w, 3000)!;
    expect(spans).toEqual([
      { startMs: 0, endMs: 800 },
      { startMs: 800, endMs: 2000 },
      { startMs: 2000, endMs: 3000 },
    ]);
  });
  it("returns null when word counts differ", () => {
    expect(reconcileScenes(["a b", "c"], w, 3000)).toBeNull();
  });
  it("adjusting a duration keeps the total and a minimum per scene", () => {
    const base = [3000, 2000, 4000];
    const total = base.reduce((a, b) => a + b);
    for (const req of [100, 1000, 2500, 5000, 99999]) {
      for (let i = 0; i < 3; i++) {
        const next = adjustSceneDuration(base, i, req);
        expect(next.reduce((a, b) => a + b)).toBe(total);
        expect(Math.min(...next)).toBeGreaterThanOrEqual(800);
      }
    }
    expect(adjustSceneDuration(base, 2, 3000)).toEqual([3000, 3000, 3000]);
  });
  it("nudging a word cannot overlap its neighbours", () => {
    const out = nudgeWord(w, 2, { startMs: 100, endMs: 99999 }, 3000);
    expect(out[2].startMs).toBeGreaterThanOrEqual(out[1].startMs + 40);
    expect(out[2].endMs).toBeLessThanOrEqual(out[3].endMs - 40 + 0);
    expect(out[2].approx).toBe(false);
  });
});
