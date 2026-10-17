import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseBatchCsv, BATCH_MAX_ROWS } from "@/shared/batch";
import { parseCsv, toCsv } from "@/shared/csv";
import { SAMPLE_SCRIPTS } from "@/shared/samples";

const defaults = { language: "en", style: "sketchy-halftone", format: "9:16", captionStyle: "auto", durationSeconds: 45 } as const;
const header = "title,mode,source_or_text,language,style,duration_seconds";
const OK = { confirmed: true, voices: { en: "demo:Samantha", tr: "demo:Yelda" } } as const;

describe("CSV parsing", () => {
  it("handles quotes, commas, embedded newlines, escaped quotes, CRLF and a BOM", () => {
    const rows = parseCsv('\uFEFFa,b,c\r\n"x, y","line1\nline2","say ""hi"""\r\n');
    expect(rows).toEqual([["a", "b", "c"], ["x, y", "line1\nline2", 'say "hi"']]);
  });
  it("detects semicolon and tab delimiters (Turkish Excel exports use ;)", () => {
    expect(parseCsv("a;b;c\n1;2;3")).toEqual([["a", "b", "c"], ["1", "2", "3"]]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("round-trips through toCsv", () => {
    const data = [["t", "s"], ['He said "no", then left', "multi\nline"]];
    expect(parseCsv(toCsv(data))).toEqual(data);
  });
});

describe("batch rows", () => {
  it("accepts script, topic and url rows and applies defaults", () => {
    const csv = [header, `Press,script,"${SAMPLE_SCRIPTS[0].script.replace(/"/g, '""')}",en,sketchy-halftone,45`, "Silk,topic,The Silk Road and ideas,tr,Vintage Engraving,", "Read,url,https://example.com/a,en,,60"].join("\n");
    const { rows, issues } = parseBatchCsv(csv, defaults);
    expect(issues).toEqual([]);
    expect(rows.map((r) => r.mode)).toEqual(["script", "topic", "url"]);
    expect(rows[1]).toMatchObject({ language: "tr", style: "vintage-engraving", durationSeconds: 45, format: "9:16" });
    expect(rows[2]).toMatchObject({ language: "en", style: "sketchy-halftone", durationSeconds: 60 });
    expect(rows[0].source).toBe(SAMPLE_SCRIPTS[0].script);
  });
  it("explains why document and audio rows cannot run from a CSV, and skips only the bad rows", () => {
    const csv = [header, "A,document,report.pdf,en,minimal-illustrated,45", "B,audio,voice.mp3,en,minimal-illustrated,45", "C,script,too short,en,minimal-illustrated,45", "D,topic,A fine topic,xx,minimal-illustrated,45", "E,topic,Another topic,en,nonsense,45", "F,topic,Okay topic,en,minimal-illustrated,5", "G,url,not-a-url,en,minimal-illustrated,45", "H,topic,Valid one,en,minimal-illustrated,45"].join("\n");
    const { rows, issues } = parseBatchCsv(csv, defaults);
    expect(rows.map((r) => r.title)).toEqual(["H"]);
    expect(issues).toHaveLength(7);
    expect(issues[0].message).toMatch(/file upload/);
    expect(issues.map((i) => i.line)).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });
  it("never assumes the language: an empty language cell is an error", () => {
    const { rows, issues } = parseBatchCsv([header, "A,topic,Some topic here,,minimal-illustrated,45", "B,topic,Another topic,tr,minimal-illustrated,45"].join("\n"), defaults);
    expect(rows.map((r) => r.title)).toEqual(["B"]);
    expect(issues).toEqual([{ line: 2, message: expect.stringMatching(/language is empty.*never assumed/) }]);
  });
  it("requires the documented columns and caps the batch size", () => {
    expect(parseBatchCsv("title,mode\nx,script", defaults).issues[0].message).toMatch(/Missing columns: source_or_text, language, style, duration_seconds/);
    const many = [header, ...Array.from({ length: BATCH_MAX_ROWS + 5 }, (_, i) => `T${i},topic,Topic ${i},en,minimal-illustrated,45`)].join("\n");
    const { rows, issues } = parseBatchCsv(many, defaults);
    expect(rows).toHaveLength(BATCH_MAX_ROWS);
    expect(issues[0].message).toMatch(/at most/);
  });
  it("reads optional override columns", () => {
    const csv = "title,mode,source_or_text,language,style,duration_seconds,format,caption_style,demo,keep_script,hook_title,music,voice_id\nX,topic,Topic here,en,risograph-editorial,30,16:9,word,yes,no,true,1,voiceA";
    const { rows, issues } = parseBatchCsv(csv, defaults);
    expect(issues).toEqual([]);
    expect(rows[0]).toMatchObject({ format: "16:9", captionStyle: "word", demo: true, keepScript: false, hookTitle: true, music: true, voiceId: "voiceA" });
  });
});

describe("batch production", () => {
  async function mods() {
    return { batch: await import("@/lib/batch"), repo: await import("@/lib/db/repo"), db: await import("@/lib/db"), produce: await import("@/lib/pipeline/produce"), paths: await import("@/lib/paths") };
  }
  const csv = (n: number) => [header, ...SAMPLE_SCRIPTS.slice(0, n).map((s) => `${s.title.replace(/,/g, "")},script,"${s.script.replace(/"/g, '""')}",${s.language},${s.style},45`)].join("\n");

  it("previews the whole batch cost before anything is created", async () => {
    const m = await mods();
    const live = m.batch.previewBatch(csv(2), { demo: false });
    expect(live.rows).toHaveLength(2);
    expect(live.totals.estimateUsd).toBeGreaterThan(0);
    expect(live.suggestedMaxSpendCents).toBeGreaterThan(Math.ceil(live.totals.estimateUsd * 100));
    expect(live.rows.every((r) => r.scenes >= 5)).toBe(true);
    const demo = m.batch.previewBatch(csv(2), { demo: true });
    expect(demo.totals.estimateUsd).toBe(0);
    expect(demo.suggestedMaxSpendCents).toBe(0);
    expect(m.repo.listProjects({}).some((p) => p.batchId)).toBe(false);
  });

  it("refuses to start until languages and voices are confirmed, and creates nothing when refused", async () => {
    const m = await mods();
    const before = m.repo.listProjects({}).length;
    await expect(m.batch.createBatch(csv(2), { name: "x", demo: true, maxParallel: 1, maxSpendCents: 0, confirmed: false, voices: OK.voices })).rejects.toMatchObject({ code: "confirmation_required" });
    await expect(m.batch.createBatch(csv(2), { name: "x", demo: true, maxParallel: 1, maxSpendCents: 0, confirmed: true, voices: { en: "demo:Samantha" } })).rejects.toMatchObject({ code: "voice_required", message: expect.stringMatching(/Türkçe/) });
    expect(m.repo.listProjects({}).length).toBe(before);
  });

  it("live rows need an explicit illustration model, and the estimate follows the chosen model", async () => {
    const m = await mods();
    const live = "title,mode,source_or_text,language,style,duration_seconds,demo\nA,topic,Some topic about ink,en,minimal-illustrated,60,false";
    const cheap = m.batch.previewBatch(live, { imageModel: "recraft/v4.1/flash/text-to-image" });
    const dear = m.batch.previewBatch(live, { imageModel: "fal-ai/nano-banana-2" });
    expect(cheap.imageUsd).toBe(0.007);
    expect(dear.imageUsd).toBe(0.08);
    expect(dear.totals.estimateUsd).toBeGreaterThan(cheap.totals.estimateUsd);
    const before = m.repo.listProjects({}).length;
    await expect(m.batch.createBatch(live, { name: "x", demo: false, maxParallel: 1, maxSpendCents: 500, ...OK })).rejects.toMatchObject({ code: "image_model_required" });
    expect(m.repo.listProjects({}).length).toBe(before);
  });

  it("records the confirmed language and voice on every project", async () => {
    const m = await mods();
    m.db.getDb().exec("UPDATE jobs SET status = 'succeeded' WHERE status IN ('queued','running')");
    const { batch } = await m.batch.createBatch(csv(2), { name: "Confirmed", demo: true, maxParallel: 2, maxSpendCents: 0, ...OK, voiceLabels: { en: "Samantha", tr: "Yelda" } });
    const projects = m.repo.listProjects({ batchId: batch.id });
    expect(projects.map((p) => [p.language, p.options.voiceId, p.options.languageConfirmed, p.options.voiceConfirmed]).sort()).toEqual([["en", "demo:Samantha", true, true], ["tr", "demo:Yelda", true, true]]);
    m.db.getDb().exec("UPDATE jobs SET status = 'succeeded' WHERE status IN ('queued','running')");
  });

  it("creates projects, queues script rows, honours max parallel and exports a folder", async () => {
    const m = await mods();
    m.db.getDb().exec("UPDATE jobs SET status = 'succeeded' WHERE status IN ('queued','running')");
    const { batch, results } = await m.batch.createBatch(csv(2), { name: "Test batch", demo: true, maxParallel: 1, maxSpendCents: 0, ...OK });
    expect(results.map((r) => r.state)).toEqual(["queued", "queued"]);
    const detail = m.batch.getBatchDetail(batch.id);
    expect(detail.counts).toMatchObject({ total: 2, queued: 2, complete: 0 });
    expect(detail.projects.every((p) => p.demo)).toBe(true);

    const first = m.repo.claimNextJob();
    expect(first?.batchId).toBe(batch.id);
    expect(m.repo.claimNextJob()).toBeNull();
    m.repo.patchJob(first!.id, { status: "succeeded" });
    expect(m.repo.claimNextJob()?.batchId).toBe(batch.id);

    const out = m.batch.exportBatch(batch.id);
    expect(out.total).toBe(2);
    expect(out.exported).toBe(0);
    const summary = fs.readFileSync(path.join(out.dir, "summary.csv"), "utf8");
    expect(summary.split("\n")[0]).toBe("title,status,language,style,duration_s,cost_usd,folder,error");
    expect(JSON.parse(fs.readFileSync(path.join(out.dir, "batch-manifest.json"), "utf8")).projects).toHaveLength(2);
  });

  it("retries only failed videos and reuses finished work", async () => {
    const m = await mods();
    m.db.getDb().exec("UPDATE jobs SET status = 'succeeded' WHERE status IN ('queued','running')");
    const { batch } = await m.batch.createBatch(csv(2), { name: "Retry batch", demo: true, maxParallel: 2, maxSpendCents: 0, ...OK });
    m.db.getDb().exec("UPDATE jobs SET status = 'succeeded' WHERE status IN ('queued','running')");
    const [a, b] = m.repo.listProjects({ batchId: batch.id });
    m.repo.patchProject(a.id, { status: "failed", error: "boom" });
    m.repo.patchProject(b.id, { status: "complete" });
    const retried = m.batch.retryFailed(batch.id);
    expect(retried).toEqual([{ projectId: a.id, ok: true, message: expect.stringMatching(/Re-queued/) }]);
    expect(m.repo.activeJobFor(a.id)?.batchId).toBe(batch.id);
    expect(m.repo.activeJobFor(b.id)).toBeNull();
  });

  it("stops a video that would push the batch past its ceiling, without calling any provider", async () => {
    const m = await mods();
    m.db.getDb().exec("UPDATE jobs SET status = 'succeeded' WHERE status IN ('queued','running')");
    const { batch } = await m.batch.createBatch(csv(1), { name: "Ceiling batch", demo: true, maxParallel: 1, maxSpendCents: 0, ...OK });
    m.db.getDb().exec("UPDATE jobs SET status = 'succeeded' WHERE status IN ('queued','running')");
    const [p] = m.repo.listProjects({ batchId: batch.id });
    m.db.getDb().prepare("UPDATE batches SET max_spend_cents = 100 WHERE id = ?").run(batch.id);
    const job = m.repo.createJob({ projectId: p.id, type: "produce", maxSpendCents: 500, batchId: batch.id, payload: { estimateUsd: 5 } });
    m.repo.patchJob(job.id, { status: "running" });
    expect(await m.produce.executeJob(job.id)).toBe("failed");
    expect(m.repo.getJob(job.id)!.error).toMatch(/Batch spend ceiling reached/);
    expect(m.repo.getProject(p.id)!.status).toBe("paused");
  });
});
