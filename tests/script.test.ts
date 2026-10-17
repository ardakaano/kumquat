import { describe, expect, it } from "vitest";
import { SAMPLE_SCRIPTS } from "@/shared/samples";
import {
  cleanSourceText,
  countWords,
  estimateSpeakingMs,
  extractiveDraft,
  findTags,
  normalizeScript,
  segmentScript,
  slugify,
  spokenText,
  tagWarnings,
  verifyVerbatim,
  wordTokens,
} from "@/shared/script";

describe("normalizeScript", () => {
  it("unifies line endings and trims without touching words", () => {
    const raw = "\uFEFF  Hello\r\nworld  \r\n\r\n\r\n\r\nAgain\u200B here.  ";
    expect(normalizeScript(raw)).toBe("Hello\nworld\n\nAgain here.");
  });
  it("keeps Turkish characters intact in NFC", () => {
    const s = "İstanbul'da ığüşöç";
    expect(normalizeScript(s)).toBe(s.normalize("NFC"));
  });
});

describe("tags and cues", () => {
  const text = "[whispers] Quiet now.\nNARRATOR: And then [pause] it ended [1].";
  it("identifies expressive tags and speaker cues, not citations", () => {
    const tags = findTags(text);
    expect(tags.map((t) => [t.kind, t.raw])).toEqual([
      ["cue", "NARRATOR:"],
      ["expressive", "[whispers]"],
      ["expressive", "[pause]"],
    ].sort((a, b) => text.indexOf(a[1]) - text.indexOf(b[1])));
    expect(findTags("see [1] and [sic2]").length).toBe(0);
  });
  it("never includes tag syntax in spoken text", () => {
    const spoken = spokenText(text);
    expect(spoken).not.toMatch(/\[(whispers|pause)\]/);
    expect(spoken).not.toContain("NARRATOR");
    expect(wordTokens(text)).toEqual(["Quiet", "now.", "And", "then", "it", "ended", "[1]."]);
  });
  it("can keep expressive tags for models that interpret them", () => {
    expect(spokenText("[whispers] Hi there", { keepExpressive: true })).toBe("[whispers] Hi there");
  });
  it("warns when the model does not support tags and stays quiet when it does", () => {
    expect(tagWarnings("[whispers] hi", false, "eleven_multilingual_v2")).toHaveLength(1);
    expect(tagWarnings("[whispers] hi", true, "eleven_v3")).toHaveLength(0);
  });
});

describe("segmentScript keeps spoken text verbatim", () => {
  for (const sample of SAMPLE_SCRIPTS) {
    it(`${sample.id}: scenes reproduce the script word for word`, () => {
      const scenes = segmentScript(sample.script, { language: sample.language, wpm: sample.language === "tr" ? 135 : 150 });
      expect(scenes.length).toBeGreaterThanOrEqual(5);
      const report = verifyVerbatim(sample.script, scenes.map((s) => s.text));
      expect(report.ok).toBe(true);
      expect(report.sceneWords).toBe(report.inputWords);
      for (const s of scenes) expect(s.words).toBeGreaterThan(0);
    });
  }

  it("a ~45s English script becomes roughly 7 to 10 scenes", () => {
    const script = SAMPLE_SCRIPTS[0].script;
    const ms = estimateSpeakingMs(script, 150);
    expect(ms).toBeGreaterThan(40_000);
    const scenes = segmentScript(script, { language: "en", wpm: 150 });
    expect(scenes.length).toBeGreaterThanOrEqual(7);
    expect(scenes.length).toBeLessThanOrEqual(12);
  });

  it("splits one very long sentence without losing a word", () => {
    const long = Array.from({ length: 90 }, (_, i) => `word${i}${i % 12 === 11 ? "," : ""}`).join(" ") + ".";
    const scenes = segmentScript(long, { language: "en", wpm: 150 });
    expect(scenes.length).toBeGreaterThan(2);
    expect(verifyVerbatim(long, scenes.map((s) => s.text)).ok).toBe(true);
  });

  it("detects a changed word", () => {
    const scenes = segmentScript("One two three. Four five six.", { language: "en", wpm: 150 });
    const tampered = scenes.map((s) => s.text.replace("five", "FIVE"));
    const r = verifyVerbatim("One two three. Four five six.", tampered);
    expect(r.ok).toBe(false);
    expect(r.firstMismatch).toMatchObject({ expected: "five", actual: "FIVE" });
  });

  it("scene boundaries ignore tags: tags stay attached to the following words", () => {
    const script = "Hello there. [whispers] This is quiet. And this is loud, but only a little bit more now.";
    const scenes = segmentScript(script, { language: "en", wpm: 150, minSceneSec: 0.5, idealSceneSec: 1 });
    expect(verifyVerbatim(script, scenes.map((s) => s.text)).ok).toBe(true);
    expect(scenes.some((s) => s.text.startsWith("[whispers]"))).toBe(true);
  });
});

describe("source helpers", () => {
  it("cleans markdown noise", () => {
    expect(cleanSourceText("# Title\n\nSome **bold** [link](http://x.y) text https://z.io")).toBe("Title\n\nSome bold link text");
  });
  it("extractive draft stays near the word budget and uses source sentences only", () => {
    const src = Array.from({ length: 30 }, (_, i) => `This is sentence number ${i} about printing presses and books.`).join(" ");
    const out = extractiveDraft(src, "en", 40);
    expect(countWords(out)).toBeGreaterThanOrEqual(36);
    expect(countWords(out)).toBeLessThanOrEqual(56);
    expect(out.startsWith("This is sentence number 0")).toBe(true);
  });
  it("slugifies Turkish titles", () => {
    expect(slugify("İstanbul'da İlk Matbaa Çalışması")).toBe("istanbul-da-ilk-matbaa-calismasi");
  });
});
