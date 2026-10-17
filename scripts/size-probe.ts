import fs from "node:fs";
for (const f of [".env", ".env.local"]) if (fs.existsSync(f)) process.loadEnvFile(f);

async function main() {
  const crf = Number(process.argv[2] ?? 23);
  const frames = Number(process.argv[3] ?? 90);
  const grain = process.argv[4] === undefined ? undefined : Number(process.argv[4]);
  const { sampleFor } = await import("../src/shared/samples");
  const { createDraft, approveScriptAndBuild } = await import("../src/lib/projects");
  const { createJob, patchJob, listAssets, deleteProject } = await import("../src/lib/db/repo");
  const { createJobContext } = await import("../src/lib/pipeline/context");
  const { ensureAudio } = await import("../src/lib/pipeline/audio");
  const { ensureSceneImages } = await import("../src/lib/pipeline/visuals");
  const { renderWithRemotion } = await import("../src/lib/pipeline/render");
  const { safeProjectPath } = await import("../src/lib/paths");
  const sample = sampleFor("en");
  const p = createDraft({ mode: "script", title: "size probe", language: "en", style: sample.style, format: "9:16", targetSeconds: 45, demo: true, scriptText: sample.script, options: { hookTitle: true } });
  await approveScriptAndBuild(p.id);
  const job = createJob({ projectId: p.id, type: "render_only" });
  patchJob(job.id, { status: "running" });
  const ctx = createJobContext(job.id);
  await ensureAudio(ctx);
  await ensureSceneImages(ctx);
  const imgs = listAssets(p.id, "image");
  console.log(`images: ${imgs.length}, avg ${(imgs.reduce((a, i) => a + i.bytes, 0) / imgs.length / 1e6).toFixed(2)} MB`);
  const out = safeProjectPath(p.id, "render/probe.mp4");
  const t = Date.now();
  await renderWithRemotion(ctx, out, { frameRange: [0, frames - 1], crf, grainScale: grain });
  const mb = fs.statSync(out).size / 1e6;
  console.log(`crf=${crf} grain=${grain ?? 1}: ${((Date.now() - t) / 1000).toFixed(0)}s for ${frames} frames, ${mb.toFixed(1)} MB → ≈ ${(mb / frames * 1320).toFixed(0)} MB for 44s`);
  ctx.dispose();
  patchJob(job.id, { status: "cancelled", finishedAt: Date.now() });
  deleteProject(p.id);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
