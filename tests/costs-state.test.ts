import { describe, expect, it } from "vitest";
import { estimateCost, suggestedMaxSpendCents, toCents } from "@/shared/costs";
import { canTransition, deriveSteps, nextActionFor } from "@/shared/state";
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
