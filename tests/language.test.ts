import { describe, expect, it } from "vitest";
import { detectLanguage, languageMismatch } from "@/shared/language";
import { SAMPLE_SCRIPTS } from "@/shared/samples";

const [en, tr] = [SAMPLE_SCRIPTS[0].script, SAMPLE_SCRIPTS[1].script];

describe("language detection", () => {
  it("tells the two sample scripts apart with confidence", () => {
    expect(detectLanguage(en)).toMatchObject({ lang: "en" });
    expect(detectLanguage(tr)).toMatchObject({ lang: "tr" });
    expect(detectLanguage(en).confidence).toBeGreaterThan(0.5);
    expect(detectLanguage(tr).confidence).toBeGreaterThan(0.5);
  });
  it("stays quiet when it cannot tell", () => {
    expect(detectLanguage("Merhaba dünya").lang).toBeNull();
    expect(detectLanguage("").lang).toBeNull();
    expect(detectLanguage("xqz vkj wpl mnb rtd fgh jkl zxc vbn").lang).toBeNull();
  });
  it("warns, never blocks, when the text looks like the other language", () => {
    expect(languageMismatch(tr, "en")).toMatch(/looks Turkish, but English is selected/);
    expect(languageMismatch(en, "tr")).toMatch(/looks English, but Turkish is selected/);
    expect(languageMismatch(en, "en")).toBeNull();
    expect(languageMismatch(tr, "tr")).toBeNull();
    expect(languageMismatch("short", "tr")).toBeNull();
  });
});
