import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { SAMPLE_SCRIPTS } from "@/shared/samples";
import { findTags, wordTokens } from "@/shared/script";

const sample = SAMPLE_SCRIPTS[0];

async function mods() {
  const repo = await import("@/lib/db/repo");
  const projects = await import("@/lib/projects");
  const ctxm = await import("@/lib/pipeline/context");
  const visuals = await import("@/lib/pipeline/visuals");
  const audio = await import("@/lib/pipeline/audio");
  const produce = await import("@/lib/pipeline/produce");
  const util = await import("@/lib/pipeline/util");
  const paths = await import("@/lib/paths");
  const exp = await import("@/lib/pipeline/export");
  const validate = await import("@/lib/pipeline/validate");
  const db = await import("@/lib/db");
  return { repo, projects, ctxm, visuals, audio, produce, util, paths, exp, validate, db };
}

function newDemo(m: Awaited<ReturnType<typeof mods>>, over: Record<string, unknown> = {}) {
  return m.projects.createDraft({ mode: "script", language: "en", style: "sketchy-halftone", format: "9:16", targetSeconds: 45, demo: true, scriptText: sample.script, options: { languageConfirmed: true, voiceConfirmed: true, voiceId: "demo:Samantha" }, ...over } as never);
}

function runningCtx(m: Awaited<ReturnType<typeof mods>>, projectId: string, maxSpendCents: number | null = 0) {
  const job = m.repo.createJob({ projectId, type: "produce", maxSpendCents });
  m.repo.patchJob(job.id, { status: "running" });
  const ctx = m.ctxm.createJobContext(job.id);
  const dispose = ctx.dispose;
  ctx.dispose = () => {
    dispose();
    m.repo.patchJob(job.id, { status: "succeeded" });
  };
  return ctx;
}

beforeAll(async () => {
  const m = await mods();
  m.db.getDb();
});

describe("storyboard", () => {
  it("segments into scenes whose spoken words equal the input, and keeps art when text is unchanged", async () => {
    const m = await mods();
    const p = newDemo(m);
    expect(p.status).toBe("script_ready");
    const res = await m.projects.approveScriptAndBuild(p.id);
    expect(res.scenes.length).toBeGreaterThanOrEqual(7);
    const texts = res.scenes.map((s) => s.text);
    expect(wordTokens(texts.join(" "))).toEqual(wordTokens(sample.script));
    expect(m.repo.getProject(p.id)!.status).toBe("storyboard_ready");

    const again = await m.projects.approveScriptAndBuild(p.id);
    expect(again.reused).toBe(res.scenes.length);
    expect(again.scenes.map((s) => s.id)).toEqual(res.scenes.map((s) => s.id));
  });

  it("repeated or simultaneous approvals never duplicate scenes (regression: 4 clicks → 60 scenes)", async () => {
    const m = await mods();
    const p = newDemo(m);
    const results = await Promise.all([1, 2, 3, 4].map(() => m.projects.approveScriptAndBuild(p.id)));
    const scenes = m.repo.listScenes(p.id);
    const single = (await m.projects.approveScriptAndBuild(p.id)).scenes.length;
    expect(scenes.length).toBe(single);
    expect(scenes.length).toBeLessThan(20);
    expect(wordTokens(scenes.map((s) => s.text).join(" "))).toEqual(wordTokens(sample.script));
    expect(new Set(results.map((r) => r.scenes.length)).size).toBe(1);
    expect(new Set(scenes.map((s) => s.idx)).size).toBe(scenes.length);
    expect(results.filter((r) => r.created > 0)).toHaveLength(1);
  });

  it("refuses manual edits while Keep Original Script is on, then versions the edit once unlocked", async () => {
    const m = await mods();
    const p = newDemo(m);
    await m.projects.approveScriptAndBuild(p.id);
    expect(() => m.projects.updateProject(p.id, { scriptText: "Something else entirely." })).toThrowError(/Keep Original Script/);
    expect(m.repo.getProject(p.id)!.scriptText).toBe(p.scriptText);
    const edited = m.projects.updateProject(p.id, { keepScript: false, scriptText: `${p.scriptText}\n\nOne more line.` });
    expect(edited.status).toBe("awaiting_script_approval");
    expect(m.repo.listScriptVersions(p.id).some((v) => v.text === p.scriptText)).toBe(true);
    expect(m.repo.getProject(p.id)!.scriptOriginal).toBe(p.scriptOriginal);
    const restored = m.projects.restoreScript(p.id, "original");
    expect(restored.scriptText).toBe(p.scriptOriginal);
    expect(restored.keepScript).toBe(true);
  });
});

describe("images: only affected scenes change", () => {
  it("regenerating scene 4 leaves every other scene's asset and file untouched (acceptance E)", async () => {
    const m = await mods();
    const p = newDemo(m);
    await m.projects.approveScriptAndBuild(p.id);
    const ctx = runningCtx(m, p.id);
    const first = await m.visuals.ensureSceneImages(ctx);
    expect(first.generated).toBe(m.repo.listScenes(p.id).length);
    ctx.dispose();

    const sha = (s: { imageAssetId: string | null }) => {
      const a = m.repo.getAsset(s.imageAssetId!)!;
      return m.util.fileSha256(m.paths.safeProjectPath(p.id, a.relPath));
    };
    const before = m.repo.listScenes(p.id);
    const snap = before.map((s) => ({ asset: s.imageAssetId, hash: s.imageHash, sha: sha(s) }));

    const regen = m.projects.regenerateScene(p.id, before[3].id, 0);
    expect(regen.type).toBe("regenerate_scene");
    m.repo.patchJob(regen.id, { status: "running" });
    expect(await m.produce.executeJob(regen.id)).toBe("succeeded");

    const after = m.repo.listScenes(p.id);
    after.forEach((s, i) => {
      if (i === 3) {
        expect(s.imageAssetId).not.toBe(snap[i].asset);
        expect(sha(s)).not.toBe(snap[i].sha);
        expect(s.imageStatus).toBe("ready");
      } else {
        expect(s.imageAssetId).toBe(snap[i].asset);
        expect(s.imageHash).toBe(snap[i].hash);
        expect(sha(s)).toBe(snap[i].sha);
      }
    });
  });

  it("a resumed run reuses finished images and makes no new provider calls", async () => {
    const m = await mods();
    const p = newDemo(m);
    await m.projects.approveScriptAndBuild(p.id);
    let ctx = runningCtx(m, p.id);
    await m.visuals.ensureSceneImages(ctx);
    ctx.dispose();
    const calls = m.repo.listProviderCalls(p.id).length;
    ctx = runningCtx(m, p.id);
    const second = await m.visuals.ensureSceneImages(ctx);
    ctx.dispose();
    expect(second.generated).toBe(0);
    expect(second.reused).toBe(m.repo.listScenes(p.id).length);
    expect(m.repo.listProviderCalls(p.id).length).toBe(calls);
  });

  it("a style change marks illustrations stale without regenerating anything", async () => {
    const m = await mods();
    const p = newDemo(m);
    await m.projects.approveScriptAndBuild(p.id);
    const ctx = runningCtx(m, p.id);
    await m.visuals.ensureSceneImages(ctx);
    ctx.dispose();
    const before = m.repo.listScenes(p.id).map((s) => s.imageAssetId);
    m.projects.updateProject(p.id, { style: "vintage-engraving" });
    const bundle = m.projects.getBundle(p.id);
    expect(bundle.project.steps.visuals).toBe("stale");
    expect(Object.values(bundle.sceneNeeds).every(Boolean)).toBe(true);
    expect(m.repo.listScenes(p.id).map((s) => s.imageAssetId)).toEqual(before);
  });
});

describe("job queue: cancel and resume (acceptance F)", () => {
  it("re-queues interrupted jobs and counts the attempt", async () => {
    const m = await mods();
    const p = newDemo(m);
    m.db.getDb().exec("UPDATE jobs SET status = 'succeeded' WHERE status IN ('queued','running')");
    const job = m.repo.createJob({ projectId: p.id, type: "produce", maxSpendCents: 0 });
    const claimed = m.repo.claimNextJob()!;
    expect(claimed.id).toBe(job.id);
    expect(claimed.status).toBe("running");
    expect(claimed.attempts).toBe(1);
    const resumed = m.repo.requeueInterruptedJobs();
    expect(resumed.map((j) => j.id)).toContain(job.id);
    expect(m.repo.getJob(job.id)!.status).toBe("queued");
    expect(m.repo.claimNextJob()!.attempts).toBe(2);
    m.repo.patchJob(job.id, { status: "succeeded" });
  });

  it("cancel stops a running job at the next checkpoint and a queued job immediately", async () => {
    const m = await mods();
    const p = newDemo(m);
    for (const j of m.repo.listJobs(p.id, 50)) m.repo.patchJob(j.id, { status: "succeeded" });
    const ctx = runningCtx(m, p.id);
    expect(() => ctx.checkpoint()).not.toThrow();
    m.repo.requestCancel(ctx.job.id);
    expect(() => ctx.checkpoint()).toThrowError(/cancelled/i);
    ctx.dispose();
    m.repo.patchJob(ctx.job.id, { status: "cancelled" });

    const queued = m.repo.createJob({ projectId: p.id, type: "produce" });
    m.repo.requestCancel(queued.id);
    expect(m.repo.getJob(queued.id)!.status).toBe("cancelled");
  });

  it("only one job per project may be queued or running", async () => {
    const m = await mods();
    const p = newDemo(m);
    await m.projects.approveScriptAndBuild(p.id);
    for (const j of m.repo.listJobs(p.id, 50)) m.repo.patchJob(j.id, { status: "succeeded" });
    m.projects.startGeneration(p.id, 0);
    expect(() => m.projects.startGeneration(p.id, 0)).toThrowError(/already queued or running/);
    m.projects.cancelActiveJob(p.id);
    expect(m.repo.activeJobFor(p.id)).toBeNull();
  });
});

describe("language and voice are never assumed", () => {
  it("generation is blocked until both are confirmed, then allowed", async () => {
    const m = await mods();
    m.db.getDb().exec("UPDATE jobs SET status = 'succeeded' WHERE status IN ('queued','running')");
    const p = newDemo(m, { options: {} });
    await m.projects.approveScriptAndBuild(p.id);
    const plan = m.projects.planGeneration(p.id);
    expect(plan.needsConfirmation).toEqual({ language: true, voice: true });
    expect(plan.blockers.join(" ")).toMatch(/Confirm the content language/);
    expect(plan.blockers.join(" ")).toMatch(/Choose and confirm the narration voice/);
    expect(() => m.projects.startGeneration(p.id, 0)).toThrowError(/Confirm the content language/);
    m.projects.updateProject(p.id, { options: { languageConfirmed: true } });
    expect(() => m.projects.startGeneration(p.id, 0)).toThrowError(/narration voice/);
    m.projects.updateProject(p.id, { options: { voiceId: "demo:Samantha", voiceLabel: "Samantha", voiceConfirmed: true } });
    expect(m.projects.planGeneration(p.id).needsConfirmation).toEqual({ language: false, voice: false });
    expect(m.projects.startGeneration(p.id, 0).type).toBe("produce");
    m.projects.cancelActiveJob(p.id);
  });

  it("changing the language or switching DEMO withdraws the voice confirmation", async () => {
    const m = await mods();
    const p = newDemo(m);
    expect(p.options.voiceConfirmed).toBe(true);
    const turkish = m.projects.updateProject(p.id, { language: "tr" });
    expect(turkish.options).toMatchObject({ languageConfirmed: false, voiceConfirmed: false, voiceId: "" });
    const again = m.projects.updateProject(p.id, { language: "tr", options: { languageConfirmed: true, voiceId: "demo:Yelda", voiceConfirmed: true } });
    expect(again.options).toMatchObject({ languageConfirmed: true, voiceConfirmed: true, voiceId: "demo:Yelda" });
    const live = m.projects.updateProject(p.id, { demo: false });
    expect(live.options.voiceConfirmed).toBe(false);
    expect(live.options.voiceId).toBe("");
  });

  it("Audio mode needs the language confirmed but has no voice to confirm", async () => {
    const m = await mods();
    const p = m.projects.createDraft({ mode: "audio", language: "en", style: "minimal-illustrated", format: "9:16", targetSeconds: 6, demo: true, source: { audioFileName: "x.wav" } });
    m.projects.updateProject(p.id, { keepScript: false, scriptText: "A transcript with enough words to build scenes from it." });
    const plan = m.projects.planGeneration(p.id);
    expect(plan.needsConfirmation).toEqual({ language: true, voice: false });
  });
});

describe("cost accounting", () => {
  it("repeated provider calls of the same kind add up instead of replacing each other", async () => {
    const m = await mods();
    const costs = await import("@/lib/costs");
    const p = newDemo(m);
    const line = { id: "claude-storyboard", label: "Storyboard direction", units: 0.003, unit: "Mtok", unitPriceUsd: 10, totalUsd: 0.03, basis: "measured-units" as const };
    costs.addActualCost(p.id, line);
    costs.addActualCost(p.id, line);
    costs.addActualCost(p.id, line);
    const actual = m.repo.getProject(p.id)!.costs.actual!;
    expect(actual.lines).toHaveLength(1);
    expect(actual.lines[0].totalUsd).toBeCloseTo(0.09, 6);
    expect(actual.lines[0].units).toBeCloseTo(0.009, 6);
    expect(actual.totalUsd).toBeCloseTo(0.09, 6);
    costs.addActualCost(p.id, { ...line, basis: "estimated" });
    expect(m.repo.getProject(p.id)!.costs.actual!.lines[0].basis).toBe("estimated");
  });
});

describe("spend ceiling", () => {
  it("refuses a provider call that would pass the maximum and tracks what was spent", async () => {
    const m = await mods();
    const p = newDemo(m);
    const ctx = runningCtx(m, p.id, 10);
    ctx.assertBudget(0.05, "first");
    ctx.charge(0.05);
    expect(ctx.spentCents()).toBeCloseTo(5, 5);
    expect(() => ctx.assertBudget(0.06, "second")).toThrowError(/Spend ceiling reached/);
    expect(() => ctx.assertBudget(0.05, "third")).not.toThrow();
    ctx.dispose();
  });
});

describe("manifest: spoken text and control tags (acceptance B, manifest part)", () => {
  it("records tags as identified non-spoken control and proves the scenes match the input", async () => {
    const m = await mods();
    const p = newDemo(m);
    await m.projects.approveScriptAndBuild(p.id);
    const fresh = m.repo.getProject(p.id)!;
    const manifest = m.exp.buildManifest(fresh, m.repo.listScenes(p.id)) as {
      script: { identifiedNonSpokenControl: { raw: string }[]; verbatimCheck: { scenesMatchNormalizedInput: boolean; inputWords: number; sceneWords: number }; spokenText: string; spokenWordCount: number };
    };
    expect(manifest.script.identifiedNonSpokenControl.map((t) => t.raw)).toEqual(findTags(sample.script).map((t) => t.raw));
    expect(manifest.script.identifiedNonSpokenControl.map((t) => t.raw)).toEqual(["[pause]", "[whispers]"]);
    expect(manifest.script.verbatimCheck.scenesMatchNormalizedInput).toBe(true);
    expect(manifest.script.verbatimCheck.inputWords).toBe(manifest.script.verbatimCheck.sceneWords);
    expect(manifest.script.spokenText).not.toMatch(/\[(pause|whispers)\]/);
    expect(manifest.script.spokenWordCount).toBe(wordTokens(sample.script).length);
  });
});

describe("audio", () => {
  it.skipIf(process.platform !== "darwin")("DEMO narration is measured per scene and reused until the script changes", async () => {
    const m = await mods();
    const p = newDemo(m, { scriptText: "First short line here. A second line follows it.\n\nAnd a third one to finish." });
    await m.projects.approveScriptAndBuild(p.id);
    let ctx = runningCtx(m, p.id);
    const out = await m.audio.ensureAudio(ctx);
    ctx.dispose();
    expect(out.reused).toBe(false);
    expect(out.info.timingSource).toBe("scene-measured");
    expect(out.info.words.map((w) => w.text)).toEqual(wordTokens(p.scriptText));
    const scenes = m.repo.listScenes(p.id);
    expect(Math.abs(scenes.reduce((a, s) => a + s.durationMs, 0) - out.info.durationMs)).toBeLessThan(5);
    for (let i = 1; i < out.info.words.length; i++) expect(out.info.words[i].startMs).toBeGreaterThanOrEqual(out.info.words[i - 1].startMs);

    ctx = runningCtx(m, p.id);
    expect((await m.audio.ensureAudio(ctx)).reused).toBe(true);
    ctx.dispose();
  });

  it("Audio mode uses the supplied file and never calls a TTS provider (acceptance D)", async () => {
    const m = await mods();
    process.env.ELEVENLABS_API_KEY = "sk_would_be_billed_if_called";
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const p = m.projects.createDraft({ mode: "audio", language: "en", style: "minimal-illustrated", format: "9:16", targetSeconds: 6, demo: false, source: { audioFileName: "voice.wav" } });
    m.paths.ensureProjectDirs(p.id);
    const rel = "uploads/voice.wav";
    const file = m.paths.safeProjectPath(p.id, rel);
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=6", "-ar", "44100", "-ac", "1", file]);
    const asset = m.repo.addAsset({ projectId: p.id, kind: "audio", relPath: rel, mime: "audio/wav", bytes: fs.statSync(file).size, meta: { userSupplied: true } });
    m.projects.updateProject(p.id, { keepScript: false, scriptText: "This is what the speaker says in the supplied recording. It has a few sentences. Captions are timed from this transcript.", source: { audioAssetId: asset.id } });
    await m.projects.approveScriptAndBuild(p.id);
    const ctx = runningCtx(m, p.id, 0);
    const out = await m.audio.ensureAudio(ctx);
    ctx.dispose();
    expect(out.info.userSupplied).toBe(true);
    expect(out.info.provider).toBe("user-supplied");
    expect(out.info.approximateTiming).toBe(true);
    expect(Math.abs(out.info.durationMs - 6000)).toBeLessThan(120);
    expect(m.repo.listProviderCalls(p.id)).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    const scenes = m.repo.listScenes(p.id);
    expect(Math.abs(scenes.reduce((a, s) => a + s.durationMs, 0) - out.info.durationMs)).toBeLessThan(5);
    fetchSpy.mockRestore();
    delete process.env.ELEVENLABS_API_KEY;
  });
});

describe("validation (acceptance G, checks)", () => {
  const make = (m: Awaited<ReturnType<typeof mods>>, w: number, h: number, seconds: number) => {
    const out = path.join(m.paths.DATA_DIR, `val-${w}x${h}.mp4`);
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `testsrc=size=${w}x${h}:rate=30:duration=${seconds}`, "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", out]);
    return out;
  };
  it("passes a correct 1080×1920 / 30 fps / H.264 + AAC file and fails a wrong one", async () => {
    const m = await mods();
    const p = newDemo(m);
    const good = make(m, 1080, 1920, 2);
    const ok = await m.validate.validateVideo({ videoPath: good, project: p, scenes: [], fps: 30, expectedFrames: 60, expectedDurationMs: 2000, format: "9:16", checkAssets: false });
    expect(ok.checks.filter((c) => !c.ok)).toEqual([]);
    expect(ok.ok).toBe(true);
    const bad = await m.validate.validateVideo({ videoPath: good, project: p, scenes: [], fps: 30, expectedFrames: 60, expectedDurationMs: 5000, format: "16:9", checkAssets: false });
    expect(bad.ok).toBe(false);
    expect(bad.checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(expect.arrayContaining(["resolution 1920×1080", "duration matches narration"]));
  });
});
