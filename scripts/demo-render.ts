import fs from "node:fs";
import path from "node:path";

for (const f of [".env", ".env.local"]) {
  const file = path.resolve(process.cwd(), f);
  if (fs.existsSync(file)) process.loadEnvFile(file);
}

async function main() {
  const lang = (process.argv[2] === "tr" ? "tr" : "en") as "tr" | "en";
  const outDir = process.argv[3];
  const { sampleFor } = await import("../src/shared/samples");
  const { createDraft, approveScriptAndBuild, startGeneration } = await import("../src/lib/projects");
  const { executeJob } = await import("../src/lib/pipeline/produce");
  const { getAsset, getProject, getJob, patchJob } = await import("../src/lib/db/repo");
  const { safeProjectPath } = await import("../src/lib/paths");

  const sample = sampleFor(lang);
  const project = createDraft({
    mode: "script",
    title: sample.title,
    language: sample.language,
    style: sample.style,
    format: "9:16",
    targetSeconds: 45,
    demo: true,
    scriptText: sample.script,
    options: { hookTitle: true, music: { enabled: true, assetId: null }, languageConfirmed: true, voiceConfirmed: true, voiceId: lang === "tr" ? "demo:Yelda" : "demo:Samantha" },
  });
  console.log("project", project.id);
  const sb = await approveScriptAndBuild(project.id);
  console.log("storyboard:", sb.scenes.length, "scenes, directed by", sb.directedBy);
  const job = startGeneration(project.id, 0);
  patchJob(job.id, { status: "running" }); // run inline; keeps a live worker from claiming it too
  const t0 = Date.now();
  const outcome = await executeJob(job.id);
  console.log("job outcome:", outcome, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const finished = getJob(job.id)!;
  if (finished.error) console.log("error:", finished.error);
  const p = getProject(project.id)!;
  console.log("status:", p.status);
  if (p.render) {
    console.log("validation:", JSON.stringify(p.render.validation.checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.name}: ${c.detail}`), null, 2));
    const video = getAsset(p.render.videoAssetId)!;
    console.log("video:", safeProjectPath(project.id, video.relPath));
    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.copyFileSync(safeProjectPath(project.id, video.relPath), path.join(outDir, `demo-${lang}.mp4`));
      const srt = p.render.srtAssetId ? getAsset(p.render.srtAssetId) : null;
      if (srt) fs.copyFileSync(safeProjectPath(project.id, srt.relPath), path.join(outDir, `demo-${lang}.srt`));
      const man = p.render.manifestAssetId ? getAsset(p.render.manifestAssetId) : null;
      if (man) fs.copyFileSync(safeProjectPath(project.id, man.relPath), path.join(outDir, `demo-${lang}.manifest.json`));
    }
  }
  process.exit(outcome === "succeeded" ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
