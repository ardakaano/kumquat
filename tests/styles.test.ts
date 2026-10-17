import { describe, expect, it } from "vitest";
import { SAMPLE_SCRIPTS } from "@/shared/samples";
import { fastHash } from "@/shared/script";
import {
  StyleInputError,
  dominantColours,
  guessBasedOn,
  lookFromStyleCaption,
  normalizeStyleInput,
  parseStyleJson,
  slugify,
  styleCaptionFromLook,
  styleInputFromText,
  styleToJson,
  uniqueStyleId,
} from "@/shared/style-input";
import { STYLE_PRESETS, applyCase, buildImagePrompt, resolveCaptionStyle } from "@/shared/styles";
import { captionTextCss } from "@/shared/caption-css";
import { snapWeight } from "@/shared/fonts";

const uid = () => Math.random().toString(36).slice(2, 7);
const MINIMAL = { name: "Ottoman Miniature", prompt: "ottoman miniature painting, flat perspective, gold leaf, mineral pigments, fine outlines" };

const issues = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof StyleInputError) return e.issues;
    throw e;
  }
  throw new Error("expected a StyleInputError");
};

describe("style input: JSON a person can write", () => {
  it("needs only a name and a prompt; everything else follows basedOn", () => {
    const { preset, warnings } = normalizeStyleInput({ ...MINIMAL, basedOn: "vintage-engraving" });
    const base = STYLE_PRESETS["vintage-engraving"];
    expect(preset).toMatchObject({ id: "ottoman-miniature", name: "Ottoman Miniature", custom: true, basedOn: "vintage-engraving", palette: base.palette, caption: base.caption, transition: base.transition, negativePrompt: base.negativePrompt });
    expect(preset.promptScaffold).toBe(MINIMAL.prompt);
    expect(preset.tagline).toMatch(/based on Vintage Engraving/);
    expect(warnings).toEqual([]);
  });

  it("partial palette and caption merge over the base; hex is normalised", () => {
    const { preset } = normalizeStyleInput({ ...MINIMAL, palette: { paper: "f1e6cc", accent: "#b32" }, caption: { font: "playfair", textCase: "upper", plate: null } });
    expect(preset.palette.paper).toBe("#F1E6CC");
    expect(preset.palette.accent).toBe("#BB3322");
    expect(preset.palette.ink).toBe(STYLE_PRESETS["minimal-illustrated"].palette.ink);
    expect(preset.caption).toMatchObject({ font: "playfair", textCase: "upper", uppercase: true, plate: null });
  });

  it("explains every problem in plain words, one line each", () => {
    const lines = issues(() => normalizeStyleInput({ name: "x", palette: { paper: "cream" }, basedOn: "anime", motion: ["spin"] }));
    expect(lines.join("\n")).toMatch(/name: name needs at least 2 characters/);
    expect(lines.join("\n")).toMatch(/prompt: prompt is required/);
    expect(lines.join("\n")).toMatch(/palette\.paper: use a hex colour/);
    expect(lines.join("\n")).toMatch(/basedOn: basedOn must be one of sketchy-halftone/);
    expect(lines.some((l) => l.startsWith("motion.0"))).toBe(true);
    expect(issues(() => normalizeStyleInput([MINIMAL]))).toEqual(["A style is a JSON object with at least a name and a prompt."]);
  });

  it("warns about unknown fields, Turkish prompts and a missing ‘no text’ instruction, but still accepts", () => {
    const { warnings } = normalizeStyleInput({ name: "Minyatür", prompt: "düz perspektif ve altın varak ile bir minyatür, ince kontur ve mineral boyalar kullan", negative: "blurry", colour: "red" });
    expect(warnings.join(" ")).toMatch(/Ignored unknown field “colour”/);
    expect(warnings.join(" ")).toMatch(/looks Turkish/);
    expect(warnings.join(" ")).toMatch(/does not mention text or watermarks/);
  });

  it("an exported style imports back unchanged (round trip, long field names accepted)", () => {
    const original = normalizeStyleInput({ ...MINIMAL, basedOn: "risograph-editorial", palette: { accent: "#FF5E7E" }, caption: { font: "bebas", effect: "outline", outlineColor: "#112233", plate: null }, motion: ["drift", "zoom-in"], motionIntensity: 1.2 }).preset;
    const exported = JSON.parse(JSON.stringify(styleToJson(original)));
    const again = normalizeStyleInput(exported).preset;
    for (const k of ["name", "tagline", "promptScaffold", "negativePrompt", "palette", "caption", "texture", "transition", "motionDefaults", "motionIntensity", "basedOn"] as const) expect(again[k]).toEqual(original[k]);
    const longNames = normalizeStyleInput({ name: "Long names", promptScaffold: MINIMAL.prompt, negativePrompt: "text, watermark", motionDefaults: ["pan-up"], custom: true, createdAt: 1 });
    expect(longNames.preset).toMatchObject({ promptScaffold: MINIMAL.prompt, negativePrompt: "text, watermark", motionDefaults: ["pan-up"] });
    expect(longNames.warnings).toEqual([]);
  });

  it("ids are readable slugs, Turkish letters folded, never a built-in id, never a taken one", () => {
    expect(slugify("Osmanlı Minyatürü — Altın")).toBe("osmanli-minyaturu-altin");
    expect(uniqueStyleId("Vintage Engraving", [])).toBe("vintage-engraving-2");
    expect(uniqueStyleId("Ink", ["ink", "ink-2"])).toBe("ink-3");
    expect(slugify("!!")).toBe("style");
  });

  it("parses one style, a list, or { styles: [...] }, and says when text is not JSON", () => {
    expect(parseStyleJson(JSON.stringify(MINIMAL))).toHaveLength(1);
    expect(parseStyleJson(JSON.stringify([MINIMAL, MINIMAL]))).toHaveLength(2);
    expect(parseStyleJson(JSON.stringify({ styles: [MINIMAL] }))).toHaveLength(1);
    expect(issues(() => parseStyleJson("A dreamy watercolour look"))[0]).toMatch(/not JSON.*Describe in words/);
    expect(issues(() => parseStyleJson('{ "name": "x", }'))[0]).toMatch(/not valid JSON/);
  });
});

describe("style from plain words (free, no AI)", () => {
  it("the words become the prompt, hex codes become the palette by role, keywords pick the base", () => {
    const input = styleInputFromText("Minyatür", "Osmanlı gravür tarzı, ince tarama, krem kağıt #F1E6CC, lacivert #1F2D5A ve kırmızı #B0302A.");
    expect(input.basedOn).toBe("vintage-engraving");
    expect(input.prompt).not.toMatch(/#/);
    expect(input.tagline).not.toMatch(/#/);
    expect(input.palette).toMatchObject({ paper: "#F1E6CC", ink: "#1F2D5A", accent: "#B0302A" });
    const { preset } = normalizeStyleInput(input);
    expect(preset.name).toBe("Minyatür");
  });
  it("keywords in English and Turkish map to the closest built-in style", () => {
    expect(guessBasedOn("a risograph print with two inks")).toBe("risograph-editorial");
    expect(guessBasedOn("karakalem eskiz, mürekkep")).toBe("sketchy-halftone");
    expect(guessBasedOn("woodcut with heavy hatching")).toBe("vintage-engraving");
    expect(guessBasedOn("soft watercolour clouds")).toBe("minimal-illustrated");
  });
});

describe("colours from an image (runs in the browser, nothing uploaded)", () => {
  it("finds the main colours, most common first", () => {
    const px: number[] = [];
    const add = (n: number, rgb: number[]) => {
      for (let i = 0; i < n; i++) px.push(rgb[0], rgb[1], rgb[2], 255);
    };
    add(700, [241, 230, 204]);
    add(200, [31, 45, 90]);
    add(100, [176, 48, 42]);
    const out = dominantColours(new Uint8ClampedArray(px), 3);
    expect(out[0]).toBe("#F1E6CC");
    expect(out).toContain("#1F2D5A");
    expect(out).toContain("#B0302A");
    expect(dominantColours(new Uint8ClampedArray([0, 0, 0, 0]))).toEqual([]);
  });
});

describe("captions: the project's own look on top of the style", () => {
  const base = STYLE_PRESETS["vintage-engraving"].caption;

  it("an empty look is exactly the style's design", () => {
    expect(resolveCaptionStyle("auto", "vintage-engraving", {})).toEqual(base);
    expect(resolveCaptionStyle("off", "vintage-engraving", { font: "lora" })).toBeNull();
  });
  it("font, case, colours, background, size and position override the style", () => {
    const t = resolveCaptionStyle("phrase", "vintage-engraving", { font: "montserrat", textCase: "upper", color: "#FFFFFF", highlight: "#FFD400", background: "box", plate: "#000000", plateOpacity: 0.5, size: "xl", position: "center-low", weight: 800 })!;
    expect(t).toMatchObject({ style: "phrase", font: "montserrat", textCase: "upper", uppercase: true, color: "#FFFFFF", highlight: "#FFD400", plate: "#000000", plateOpacity: 0.5, sizeRatio: 0.068, position: "center-low", weight: 800 });
    const none = resolveCaptionStyle("auto", "vintage-engraving", { background: "none", effect: "outline", outlineColor: "#101010" })!;
    expect(none.plate).toBeNull();
    expect(captionTextCss(none, 50)).toMatchObject({ WebkitTextStroke: "4.5px #101010", paintOrder: "stroke fill" });
    expect(captionTextCss({ ...none, effect: undefined }, 50).textShadow).toBeTruthy();
    expect(captionTextCss(base, 50).textShadow).toBeUndefined();
  });
  it("a box without a colour uses the style's ink; fonts snap to weights they really have", () => {
    const t = resolveCaptionStyle("auto", "minimal-illustrated", { background: "box" })!;
    expect(t.plate).toBe(STYLE_PRESETS["minimal-illustrated"].caption.plate);
    expect(snapWeight("bebas", 800)).toBe(400);
    expect(snapWeight("courier", 600)).toBe(700);
    expect(snapWeight("sans", 650)).toBe(600);
  });
  it("letter case is locale-aware, so Turkish İ/ı come out right", () => {
    expect(applyCase("istanbul ışığı", "upper", "tr")).toBe("İSTANBUL IŞIĞI");
    expect(applyCase("istanbul", "upper", "en")).toBe("ISTANBUL");
    expect(applyCase("IŞIK İZMİR", "lower", "tr")).toBe("ışık izmir");
    expect(applyCase("ışığın yolu ve “istanbul”", "title", "tr")).toBe("Işığın Yolu Ve “İstanbul”");
    expect(applyCase("As Written", "as-written", "en")).toBe("As Written");
  });
  it("the style editor converts a style's caption to a look and back without losing anything", () => {
    const caption = { style: "word" as const, font: "caveat" as const, textCase: "title" as const, weight: 700, color: "#FFFFFF", highlight: "#FFCC00", plate: null, effect: "shadow" as const, sizeRatio: 0.058, position: "center-low" as const };
    const look = lookFromStyleCaption(caption);
    expect(look).toMatchObject({ font: "caveat", textCase: "title", background: "none", size: "l", effect: "shadow" });
    expect(styleCaptionFromLook(look, caption)).toMatchObject({ ...caption, uppercase: false });
  });
});

/* ------------------------------ server: library, projects, render ------------------------------ */

async function mods() {
  const styles = await import("@/lib/styles");
  const projects = await import("@/lib/projects");
  const repo = await import("@/lib/db/repo");
  const render = await import("@/shared/render");
  const sharedStyles = await import("@/shared/styles");
  const batch = await import("@/lib/batch");
  const db = await import("@/lib/db");
  return { styles, projects, repo, render, sharedStyles, batch, db };
}

const sample = SAMPLE_SCRIPTS[0];
const draft = (m: Awaited<ReturnType<typeof mods>>, style: string, over: Record<string, unknown> = {}) =>
  m.projects.createDraft({ mode: "script", language: "en", style, format: "9:16", targetSeconds: 45, demo: true, scriptText: sample.script, options: { languageConfirmed: true, voiceConfirmed: true, voiceId: "demo:Samantha" }, ...over } as never);

describe("style library on the server", () => {
  it("a saved style is used everywhere by id: prompts, render props, placeholder-art hashes", async () => {
    const m = await mods();
    const name = `Gold Leaf ${uid()}`;
    const { style } = m.styles.createStyle({ name, prompt: "gilded manuscript illumination, gold leaf, lapis blue, fine black outlines", basedOn: "vintage-engraving", palette: { paper: "#F3EAD3" } }, "json");
    expect(style.id).toBe(slugify(name));
    expect(m.styles.listAllStyles().map((s) => s.id)).toEqual(expect.arrayContaining(["sketchy-halftone", style.id]));
    expect(m.sharedStyles.getPreset(style.id).promptScaffold).toMatch(/gilded manuscript/);

    const p = draft(m, style.id);
    await m.projects.approveScriptAndBuild(p.id);
    const bundle = m.projects.getBundle(p.id);
    expect(Object.keys(bundle.styles)).toEqual([style.id]);
    const scene = bundle.scenes[0];
    expect(buildImagePrompt({ visualPrompt: scene.visualPrompt, presetId: style.id, format: "9:16" }).prompt).toMatch(/gilded manuscript/);
    const props = m.render.buildRenderProps({ project: bundle.project, scenes: bundle.scenes, settings: m.repo.getSettings(), media: { image: () => "", narration: () => null, music: () => null, baseUrl: "" } } as never);
    expect(props.styles?.[style.id]?.palette.paper).toBe("#F3EAD3");
    expect(props.language).toBe("en");

    const before = m.render.imageHashFor({ scene, project: bundle.project, modelId: "x" });
    m.styles.updateStyle(style.id, { ...styleToJson(style), palette: { ...style.palette, paper: "#000000" } });
    expect(m.styles.getCustomStyle(style.id)?.palette.paper).toBe("#000000");
    expect(m.render.imageHashFor({ scene, project: bundle.project, modelId: "x" })).not.toBe(before);
    m.projects.deleteProjectById(p.id);
  });

  it("built-in styles keep their old hashes, so existing videos are not marked out of date", async () => {
    const m = await mods();
    const p = draft(m, "vintage-engraving");
    await m.projects.approveScriptAndBuild(p.id);
    const { project, scenes } = m.projects.getBundle(p.id);
    const s = scenes[0];
    const { prompt, negative } = buildImagePrompt({ visualPrompt: s.visualPrompt, presetId: "vintage-engraving", bible: project.options.styleBible, format: "9:16" });
    const old = fastHash(["demo", prompt, negative, m.render.sceneSeed(project, s), project.options.styleBible.referenceAssetIds.join(","), project.format].join("|"));
    expect(m.render.imageHashFor({ scene: s, project, modelId: "x" })).toBe(old);
    const settings = m.repo.getSettings();
    const plain = m.render.renderHashFor(project, scenes, settings);
    expect(m.render.renderHashFor({ ...project, options: { ...project.options, captionLook: {} } }, scenes, settings)).toBe(plain);
    expect(m.render.renderHashFor({ ...project, options: { ...project.options, captionLook: { font: "lora" } } }, scenes, settings)).not.toBe(plain);
    m.projects.deleteProjectById(p.id);
  });

  it("unknown styles are refused with a clear message", async () => {
    const m = await mods();
    expect(() => draft(m, "no-such-style")).toThrowError(/Unknown style “no-such-style”/);
    const p = draft(m, "sketchy-halftone");
    expect(() => m.projects.updateProject(p.id, { style: "nope-nope" })).toThrowError(/Unknown style/);
    m.projects.deleteProjectById(p.id);
  });

  it("a style in use cannot be deleted; built-in styles cannot be edited or deleted", async () => {
    const m = await mods();
    const { style } = m.styles.createStyle({ name: `In Use ${uid()}`, prompt: "thick gouache shapes, chalky texture, warm palette" }, "text");
    const p = draft(m, style.id, { title: "Kept project" });
    expect(() => m.styles.deleteStyle(style.id)).toThrowError(/in use: 1 project uses it \(“Kept project”\)/);
    m.projects.deleteProjectById(p.id);
    m.styles.deleteStyle(style.id);
    expect(m.styles.getCustomStyle(style.id)).toBeNull();
    expect(() => m.styles.deleteStyle("vintage-engraving")).toThrowError(/Built-in styles cannot be deleted/);
    expect(() => m.styles.updateStyle("vintage-engraving", MINIMAL)).toThrowError(/Duplicate it/);
    expect(() => m.styles.deleteStyle("missing-style")).toThrowError(/Style not found/);
  });

  it("the Settings default style is protected too", async () => {
    const m = await mods();
    const { style } = m.styles.createStyle({ name: `Default ${uid()}`, prompt: "soft pastel crayon on rough paper, gentle light" }, "text");
    const s = m.repo.getSettings();
    m.repo.saveSettings({ ...s, defaults: { ...s.defaults, style: style.id } });
    expect(() => m.styles.deleteStyle(style.id)).toThrowError(/default style in Settings/);
    m.repo.saveSettings(s);
    m.styles.deleteStyle(style.id);
  });

  it("imports are all or nothing and name the broken entry", async () => {
    const m = await mods();
    const before = m.styles.listCustomStyles().length;
    const good = { name: `Good ${uid()}`, prompt: "linocut print, bold carved lines, two colours" };
    expect(() => m.styles.importStyles(JSON.stringify([good, { name: "Broken", palette: { paper: "beige" } }]))).toThrowError(/Style “Broken”: prompt: prompt is required[\s\S]*Style “Broken”: palette\.paper[\s\S]*Nothing was imported/);
    expect(m.styles.listCustomStyles().length).toBe(before);
    const out = m.styles.importStyles(JSON.stringify({ styles: [good, { ...good }] }));
    expect(out.styles.map((s) => s.id)).toEqual([slugify(good.name), `${slugify(good.name)}-2`]);
    for (const s of out.styles) m.styles.deleteStyle(s.id);
  });

  it("batch CSVs can name a user style by id or by name", async () => {
    const m = await mods();
    const { style } = m.styles.createStyle({ name: `Batch Ink ${uid()}`, prompt: "brush ink on rice paper, wet edges, sparse" }, "text");
    const csv = `title,mode,source_or_text,language,style,duration_seconds\nA,topic,Ink and paper,en,${style.name},45\nB,topic,More ink,en,${style.id},45\nC,topic,Other,en,watercolour,45`;
    const preview = m.batch.previewBatch(csv, { demo: true });
    expect(preview.rows.map((r) => r.style)).toEqual([style.id, style.id]);
    expect(preview.issues[0].message).toMatch(/Unknown style “watercolour”.*batch-ink/);
    m.styles.deleteStyle(style.id);
  });

  it("drafting from words is free without AI and refuses AI without a key", async () => {
    const m = await mods();
    const settings = m.repo.getSettings();
    const free = await m.styles.draftStyle({ name: "Riso", description: "a risograph print with pink and blue inks #FF5E7E #2B3FD6 on cream", ai: false, settings });
    expect(free).toMatchObject({ costUsd: 0, aiAssisted: false, preset: { basedOn: "risograph-editorial", name: "Riso" } });
    await expect(m.styles.draftStyle({ name: "x", description: "a risograph print with pink inks", ai: true, settings })).rejects.toMatchObject({ code: "missing_key" });
    await expect(m.styles.draftStyle({ name: "x", description: "short", ai: false, settings })).rejects.toMatchObject({ code: "too_short" });
    expect(m.styles.styleDraftCostUsd(settings)).toBeLessThan(0.03);
  });
});
