import { describe, expect, it } from "vitest";
import { estimateCost, suggestedMaxSpendCents, toCents } from "@/shared/costs";
import { canTransition, deriveSteps, nextActionFor } from "@/shared/state";
import { imageHashFor } from "@/shared/render";
import { approxSceneCount, imageCostPerImageUsd, imageModelFor } from "@/shared/image-models";
import { DEFAULT_SETTINGS, PROJECT_STATUSES, type Project, type Scene } from "@/shared/types";
import { defaultStyleBible } from "@/shared/styles";
import { ProjectOptionsSchema } from "@/shared/types";

const project = (over: Partial<Project> = {}): Project => ({
  id: "p1", title: "T", mode: "script", status: "storyboard_ready", language: "en", style: "sketchy-halftone", format: "9:16", targetSeconds: 45,
  demo: false, keepScript: true, scriptOriginal: "Hello world. This is a script.", scriptText: "Hello world. This is a script.",
  options: ProjectOptionsSchema.parse({ styleBible: defaultStyleBible("sketchy-halftone") }), source: {},
  steps: { script: "pending", storyboard: "pending", audio: "pending", visuals: "pending", render: "pending" },
  audio: null, render: null, costs: {}, error: null, thumbnailAssetId: null, finalDurationMs: null, createdAt: 0, updatedAt: 0, ...over,
});
const scene = (i: number, text: string, over: Partial<Scene> = {}): Scene => ({
  id: `s${i}`, projectId: "p1", idx: i, text, durationMs: 4000, startMs: i * 4000, visualPrompt: "x", transition: "crossfade", motion: "zoom-in", styleOverride: null,
  imageAssetId: null, imageStatus: "empty", imageHash: null, imageSource: null, animate: false, seedBump: 0, notes: "", error: null, updatedAt: 0, ...over,
});

describe("cost estimates", () => {
  it("DEMO mode is free and says so", () => {
    const e = estimateCost({ project: project({ demo: true }), scenes: [scene(0, "Hello world.")], settings: DEFAULT_SETTINGS });
    expect(e.totalUsd).toBe(0);
    expect(e.note).toMatch(/no paid API calls/i);
  });
  it("live mode itemises narration and illustrations from Settings prices and labels them estimated", () => {
    const scenes = [scene(0, "Hello world."), scene(1, "This is a script.")];
    const e = estimateCost({ project: project(), scenes, settings: DEFAULT_SETTINGS });
    const img = e.lines.find((l) => l.id === "images")!;
    expect(img.units).toBe(2);
    expect(img.totalUsd).toBeCloseTo(2 * DEFAULT_SETTINGS.prices.imageUsd, 5);
    expect(e.lines.find((l) => l.id === "voice")).toBeTruthy();
    expect(e.lines.every((l) => l.basis === "estimated")).toBe(true);
    expect(e.note).toMatch(/estimated/i);
  });
  it("existing images are not charged again", () => {
    const settings = DEFAULT_SETTINGS;
    const s0 = scene(0, "Hello world.", { imageStatus: "ready", imageAssetId: "a", imageSource: "uploaded", imageHash: "uploaded:a" });
    const e = estimateCost({ project: project(), scenes: [s0, scene(1, "x y")], settings });
    expect(e.lines.find((l) => l.id === "images")!.units).toBe(1);
  });
  it("suggested ceiling adds headroom but never exceeds the configured maximum", () => {
    expect(suggestedMaxSpendCents(1, DEFAULT_SETTINGS)).toBe(130);
    expect(suggestedMaxSpendCents(100, DEFAULT_SETTINGS)).toBe(toCents(DEFAULT_SETTINGS.limits.maxSpendPerVideoUsd));
    expect(suggestedMaxSpendCents(0.01, DEFAULT_SETTINGS)).toBe(25);
  });
});

describe("the illustration model is chosen per project", () => {
  const withModel = (imageModel: string) => project({ options: ProjectOptionsSchema.parse({ styleBible: defaultStyleBible("sketchy-halftone"), imageModel }) });
  const two = [scene(0, "Hello world."), scene(1, "This is a script.")];

  it("a project's own model wins; an empty choice falls back to the Settings default", () => {
    expect(imageModelFor(withModel("fal-ai/flux/dev"), DEFAULT_SETTINGS)).toBe("fal-ai/flux/dev");
    expect(imageModelFor(withModel(""), DEFAULT_SETTINGS)).toBe(DEFAULT_SETTINGS.models.image);
  });
  it("the estimate uses the chosen model's own price, not one global number", () => {
    const cheap = estimateCost({ project: withModel("recraft/v4.1/flash/text-to-image"), scenes: two, settings: DEFAULT_SETTINGS }).lines.find((l) => l.id === "images")!;
    const dear = estimateCost({ project: withModel("fal-ai/nano-banana-2"), scenes: two, settings: DEFAULT_SETTINGS }).lines.find((l) => l.id === "images")!;
    expect(cheap.unitPriceUsd).toBe(0.007);
    expect(cheap.label).toContain("recraft/v4.1/flash");
    expect(dear.unitPriceUsd).toBe(0.08);
    expect(dear.totalUsd).toBeCloseTo(0.16, 5);
  });
  it("per-megapixel models are priced at the size Frameflow requests", () => {
    expect(imageCostPerImageUsd("fal-ai/flux/dev", 0.5)).toBeCloseTo(0.059, 3);
    expect(imageCostPerImageUsd("openai/gpt-image-2.5/flare/text-to-image", 0.5)).toBe(0.016);
  });
  it("an unknown (custom) model falls back to the price in Settings", () => {
    expect(imageCostPerImageUsd("someone/custom-model", 0.123)).toBe(0.123);
    const e = estimateCost({ project: withModel("someone/custom-model"), scenes: two, settings: { ...DEFAULT_SETTINGS, prices: { ...DEFAULT_SETTINGS.prices, imageUsd: 0.123 } } });
    expect(e.lines.find((l) => l.id === "images")!.unitPriceUsd).toBe(0.123);
  });
  it("switching the model makes finished illustrations stale, and switching back makes them current again", () => {
    const a = withModel("recraft/v4.1/flash/text-to-image");
    const s0 = scene(0, "Hello world.");
    const ready = (p: Project) => ({ ...s0, imageStatus: "ready" as const, imageAssetId: "a", imageSource: "generated" as const, imageHash: imageHashFor({ scene: s0, project: p, modelId: imageModelFor(p, DEFAULT_SETTINGS) }) });
    const done = [ready(a)];
    expect(deriveSteps({ project: a, scenes: done, settings: DEFAULT_SETTINGS }).visuals).toBe("ready");
    const b = withModel("bytedance/seedream/v5/flash/text-to-image");
    expect(deriveSteps({ project: b, scenes: done, settings: DEFAULT_SETTINGS }).visuals).toBe("stale");
    const again = estimateCost({ project: b, scenes: done, settings: DEFAULT_SETTINGS }).lines.find((l) => l.id === "images")!;
    expect(again.units).toBe(1);
    expect(deriveSteps({ project: a, scenes: done, settings: DEFAULT_SETTINGS }).visuals).toBe("ready");
  });
  it("estimates a scene count before any storyboard exists", () => {
    expect(approxSceneCount(45)).toBe(7);
    expect(approxSceneCount(90)).toBe(14);
    expect(approxSceneCount(5)).toBe(3);
  });
});

describe("state machine", () => {
  it("allows the documented happy path and rejects shortcuts", () => {
    const path = ["draft", "script_ready", "awaiting_script_approval", "storyboard_ready", "awaiting_generation_approval", "generating_audio", "generating_visuals", "assembling", "rendering", "validating", "complete"] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i], path[i + 1])).toBe(true);
    expect(canTransition("draft", "complete")).toBe(false);
    expect(canTransition("script_ready", "rendering")).toBe(false);
  });
  it("every status can reach cancelled or is terminal-safe, and statuses are unique", () => {
    expect(new Set(PROJECT_STATUSES).size).toBe(PROJECT_STATUSES.length);
    for (const s of ["generating_audio", "generating_visuals", "rendering"] as const) expect(canTransition(s, "cancelled")).toBe(true);
    expect(canTransition("failed", "generating_audio")).toBe(true);
  });
  it("derives stale steps instead of storing them", () => {
    const p = project({ status: "complete", scriptText: "Hello world. This is a script." });
    const scenes = [scene(0, "Hello world.", { imageStatus: "ready", imageAssetId: "a", imageHash: "old", imageSource: "generated" }), scene(1, "This is a script.")];
    const steps = deriveSteps({ project: p, scenes, settings: DEFAULT_SETTINGS });
    expect(steps.storyboard).toBe("ready");
    expect(steps.visuals).toBe("stale");
    expect(steps.render).toBe("pending");
    const edited = deriveSteps({ project: { ...p, scriptText: "Hello there. This is a script." }, scenes, settings: DEFAULT_SETTINGS });
    expect(edited.storyboard).toBe("stale");
  });
  it("picks one clear next action", () => {
    const p = project({ status: "awaiting_script_approval" });
    expect(nextActionFor(p, [], deriveSteps({ project: p, scenes: [], settings: DEFAULT_SETTINGS })).id).toBe("approve_script");
    const q = project({ status: "storyboard_ready" });
    const sc = [scene(0, "Hello world."), scene(1, "This is a script.")];
    expect(nextActionFor(q, sc, deriveSteps({ project: q, scenes: sc, settings: DEFAULT_SETTINGS })).id).toBe("review_generation");
    const r = project({ status: "rendering" });
    expect(nextActionFor(r, sc, deriveSteps({ project: r, scenes: sc, settings: DEFAULT_SETTINGS })).id).toBe("cancel");
    const f = project({ status: "failed" });
    expect(nextActionFor(f, sc, deriveSteps({ project: f, scenes: sc, settings: DEFAULT_SETTINGS })).id).toBe("resume");
  });
});
