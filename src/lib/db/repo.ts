import fs from "node:fs";
import { getDb, tx, type DB, type SqlValue } from "./index";
import { newId } from "../ids";
import { projectDir } from "../paths";
import {
  AppSettingsSchema,
  AudioInfoSchema,
  DEFAULT_SETTINGS,
  ProjectOptionsSchema,
  ProjectSourceSchema,
  type AppSettings,
  type Asset,
  type AssetKind,
  type AudioInfo,
  type ImageStatus,
  type Job,
  type JobStatus,
  type JobStep,
  type JobType,
  type LogEntry,
  type Project,
  type ProjectCosts,
  type ProjectOptions,
  type ProjectSource,
  type ProjectStatus,
  type RenderInfo,
  type Scene,
  type StepMap,
  type StyleId,
} from "@/shared/types";

type Row = Record<string, unknown>;
const d = (db?: DB) => db ?? getDb();
const parse = <T>(s: unknown, fallback: T): T => {
  if (typeof s !== "string" || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};
const plain = (r: unknown): Row | undefined => (r ? { ...(r as Row) } : undefined);

const PENDING_STEPS: StepMap = { script: "pending", storyboard: "pending", audio: "pending", visuals: "pending", render: "pending" };

function rowToProject(r: Row): Project {
  return {
    id: r.id as string,
    title: r.title as string,
    mode: r.mode as Project["mode"],
    status: r.status as ProjectStatus,
    language: r.language as Project["language"],
    style: r.style as StyleId,
    format: r.format as Project["format"],
    targetSeconds: r.target_seconds as number,
    demo: !!r.demo,
    keepScript: !!r.keep_script,
    scriptOriginal: r.script_original as string,
    scriptText: r.script_text as string,
    options: ProjectOptionsSchema.parse(parse(r.options_json, {})),
    source: ProjectSourceSchema.parse(parse(r.source_json, {})),
    steps: { ...PENDING_STEPS },
    audio: r.audio_json ? AudioInfoSchema.parse(parse(r.audio_json, null)) : null,
    render: r.render_json ? parse<RenderInfo | null>(r.render_json, null) : null,
    costs: parse<ProjectCosts>(r.costs_json, {}),
    error: (r.error as string) ?? null,
    thumbnailAssetId: (r.thumbnail_asset_id as string) ?? null,
    finalDurationMs: (r.final_duration_ms as number) ?? null,
    batchId: (r.batch_id as string) ?? null,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
  };
}

export interface NewProject {
  id: string;
  title: string;
  mode: Project["mode"];
  language: Project["language"];
  style: StyleId;
  format: Project["format"];
  targetSeconds: number;
  demo: boolean;
  keepScript: boolean;
  scriptText: string;
  options: ProjectOptions;
  source: ProjectSource;
  status?: ProjectStatus;
  batchId?: string | null;
}

export function createProject(p: NewProject, db?: DB): Project {
  const now = Date.now();
  d(db)
    .prepare(
      `INSERT INTO projects (id,title,mode,status,language,style,format,target_seconds,demo,keep_script,script_original,script_text,options_json,source_json,costs_json,batch_id,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      p.id, p.title, p.mode, p.status ?? "draft", p.language, p.style, p.format, p.targetSeconds,
      p.demo ? 1 : 0, p.keepScript ? 1 : 0, p.scriptText, p.scriptText,
      JSON.stringify(p.options), JSON.stringify(p.source), "{}", p.batchId ?? null, now, now,
    );
  return getProject(p.id, db)!;
}

export function getProject(id: string, db?: DB): Project | null {
  const r = plain(d(db).prepare("SELECT * FROM projects WHERE id = ?").get(id));
  return r ? rowToProject(r) : null;
}

export function listProjects(opts: { q?: string; batchId?: string } = {}, db?: DB): Project[] {
  const where: string[] = [];
  const args: SqlValue[] = [];
  if (opts.q?.trim()) {
    where.push("(title LIKE ? OR script_text LIKE ?)");
    args.push(`%${opts.q.trim()}%`, `%${opts.q.trim()}%`);
  }
  if (opts.batchId) {
    where.push("batch_id = ?");
    args.push(opts.batchId);
  }
  const sql = `SELECT * FROM projects ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY updated_at DESC`;
  return (d(db).prepare(sql).all(...args) as Row[]).map((r) => rowToProject({ ...r }));
}

export type ProjectPatch = Partial<{
  title: string;
  status: ProjectStatus;
  language: Project["language"];
  style: StyleId;
  format: Project["format"];
  targetSeconds: number;
  demo: boolean;
  keepScript: boolean;
  scriptOriginal: string;
  scriptText: string;
  options: ProjectOptions;
  source: ProjectSource;
  audio: AudioInfo | null;
  render: RenderInfo | null;
  costs: ProjectCosts;
  error: string | null;
  thumbnailAssetId: string | null;
  finalDurationMs: number | null;
}>;

const PATCH_COLUMNS: Record<keyof ProjectPatch, [string, (v: never) => SqlValue]> = {
  title: ["title", (v: string) => v],
  status: ["status", (v: string) => v],
  language: ["language", (v: string) => v],
  style: ["style", (v: string) => v],
  format: ["format", (v: string) => v],
  targetSeconds: ["target_seconds", (v: number) => v],
  demo: ["demo", (v: boolean) => (v ? 1 : 0)],
  keepScript: ["keep_script", (v: boolean) => (v ? 1 : 0)],
  scriptOriginal: ["script_original", (v: string) => v],
  scriptText: ["script_text", (v: string) => v],
  options: ["options_json", (v: unknown) => JSON.stringify(v)],
  source: ["source_json", (v: unknown) => JSON.stringify(v)],
  audio: ["audio_json", (v: unknown) => (v ? JSON.stringify(v) : null)],
  render: ["render_json", (v: unknown) => (v ? JSON.stringify(v) : null)],
  costs: ["costs_json", (v: unknown) => JSON.stringify(v)],
  error: ["error", (v: string | null) => v],
  thumbnailAssetId: ["thumbnail_asset_id", (v: string | null) => v],
  finalDurationMs: ["final_duration_ms", (v: number | null) => v],
} as never;

export function patchProject(id: string, patch: ProjectPatch, db?: DB): Project | null {
  const sets: string[] = [];
  const args: SqlValue[] = [];
  for (const key of Object.keys(patch) as (keyof ProjectPatch)[]) {
    if (patch[key] === undefined) continue;
    const [col, map] = PATCH_COLUMNS[key];
    sets.push(`${col} = ?`);
    args.push((map as (v: unknown) => SqlValue)(patch[key]));
  }
  if (!sets.length) return getProject(id, db);
  sets.push("updated_at = ?");
  args.push(Date.now(), id);
  d(db).prepare(`UPDATE projects SET ${sets.join(", ")} WHERE id = ?`).run(...args);
  return getProject(id, db);
}

export function touchProject(id: string, db?: DB) {
  d(db).prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(Date.now(), id);
}

export function deleteProject(id: string, db?: DB) {
  d(db).prepare("DELETE FROM projects WHERE id = ?").run(id);
  const dir = projectDir(id);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ------------------------------ scenes ------------------------------ */

function rowToScene(r: Row, startMs: number): Scene {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    idx: r.idx as number,
    text: r.text as string,
    durationMs: r.duration_ms as number,
    startMs,
    visualPrompt: r.visual_prompt as string,
    transition: r.transition as Scene["transition"],
    motion: r.motion as Scene["motion"],
    styleOverride: (r.style_override as StyleId) ?? null,
    imageAssetId: (r.image_asset_id as string) ?? null,
    imageStatus: r.image_status as ImageStatus,
    imageHash: (r.image_hash as string) ?? null,
    imageSource: (r.image_source as Scene["imageSource"]) ?? null,
    animate: !!r.animate,
    seedBump: (r.seed_bump as number) ?? 0,
    notes: r.notes as string,
    error: (r.error as string) ?? null,
    updatedAt: r.updated_at as number,
  };
}

export function listScenes(projectId: string, db?: DB): Scene[] {
  const rows = d(db).prepare("SELECT * FROM scenes WHERE project_id = ? ORDER BY idx ASC").all(projectId) as Row[];
  let cursor = 0;
  return rows.map((r) => {
    const s = rowToScene({ ...r }, cursor);
    cursor += s.durationMs;
    return s;
  });
}

export function getScene(id: string, db?: DB): Scene | null {
  const r = plain(d(db).prepare("SELECT * FROM scenes WHERE id = ?").get(id));
  if (!r) return null;
  const all = listScenes(r.project_id as string, db);
  return all.find((s) => s.id === id) ?? null;
}

export interface NewScene {
  id?: string;
  text: string;
  durationMs: number;
  visualPrompt?: string;
  transition?: Scene["transition"];
  motion?: Scene["motion"];
  styleOverride?: StyleId | null;
  notes?: string;
}

export function replaceScenes(projectId: string, scenes: NewScene[], db?: DB): Scene[] {
  const conn = d(db);
  tx(conn, () => {
    conn.prepare("DELETE FROM scenes WHERE project_id = ?").run(projectId);
    const ins = conn.prepare(
      `INSERT INTO scenes (id,project_id,idx,text,duration_ms,visual_prompt,transition,motion,style_override,notes,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    );
    scenes.forEach((s, i) =>
      ins.run(
        s.id ?? newId("scn"), projectId, i, s.text, Math.round(s.durationMs), s.visualPrompt ?? "",
        s.transition ?? "crossfade", s.motion ?? "zoom-in", s.styleOverride ?? null, s.notes ?? "", Date.now(),
      ),
    );
  });
  touchProject(projectId, db);
  return listScenes(projectId, db);
}

export type ScenePatch = Partial<{
  text: string;
  durationMs: number;
  visualPrompt: string;
  transition: Scene["transition"];
  motion: Scene["motion"];
  styleOverride: StyleId | null;
  imageAssetId: string | null;
  imageStatus: ImageStatus;
  imageHash: string | null;
  imageSource: Scene["imageSource"];
  animate: boolean;
  seedBump: number;
  notes: string;
  error: string | null;
  idx: number;
}>;

const SCENE_COLUMNS: Record<keyof ScenePatch, [string, (v: never) => SqlValue]> = {
  text: ["text", (v: string) => v],
  durationMs: ["duration_ms", (v: number) => Math.round(v)],
  visualPrompt: ["visual_prompt", (v: string) => v],
  transition: ["transition", (v: string) => v],
  motion: ["motion", (v: string) => v],
  styleOverride: ["style_override", (v: string | null) => v],
  imageAssetId: ["image_asset_id", (v: string | null) => v],
  imageStatus: ["image_status", (v: string) => v],
  imageHash: ["image_hash", (v: string | null) => v],
  imageSource: ["image_source", (v: string | null) => v],
  animate: ["animate", (v: boolean) => (v ? 1 : 0)],
  seedBump: ["seed_bump", (v: number) => v],
  notes: ["notes", (v: string) => v],
  error: ["error", (v: string | null) => v],
  idx: ["idx", (v: number) => v],
} as never;

export function patchScene(id: string, patch: ScenePatch, db?: DB) {
  const sets: string[] = [];
  const args: SqlValue[] = [];
  for (const key of Object.keys(patch) as (keyof ScenePatch)[]) {
    if (patch[key] === undefined) continue;
    const [col, map] = SCENE_COLUMNS[key];
    sets.push(`${col} = ?`);
    args.push((map as (v: unknown) => SqlValue)(patch[key]));
  }
  if (!sets.length) return;
  sets.push("updated_at = ?");
  args.push(Date.now(), id);
  const conn = d(db);
  conn.prepare(`UPDATE scenes SET ${sets.join(", ")} WHERE id = ?`).run(...args);
  const row = conn.prepare("SELECT project_id FROM scenes WHERE id = ?").get(id) as Row | undefined;
  if (row) touchProject(row.project_id as string, db);
}

export function setSceneOrder(projectId: string, orderedIds: string[], db?: DB) {
  const conn = d(db);
  tx(conn, () => {
    const upd = conn.prepare("UPDATE scenes SET idx = ?, updated_at = ? WHERE id = ? AND project_id = ?");
    orderedIds.forEach((sid, i) => upd.run(i, Date.now(), sid, projectId));
  });
  touchProject(projectId, db);
}

export function setSceneDurations(projectId: string, durations: { id: string; durationMs: number }[], db?: DB) {
  const conn = d(db);
  tx(conn, () => {
    const upd = conn.prepare("UPDATE scenes SET duration_ms = ?, updated_at = ? WHERE id = ? AND project_id = ?");
    for (const x of durations) upd.run(Math.round(x.durationMs), Date.now(), x.id, projectId);
  });
  touchProject(projectId, db);
}

export function deleteSceneRow(id: string, db?: DB) {
  d(db).prepare("DELETE FROM scenes WHERE id = ?").run(id);
}

export function insertSceneAfter(projectId: string, afterIdx: number, scene: NewScene & { id?: string }, db?: DB): string {
  const conn = d(db);
  const id = scene.id ?? newId("scn");
  tx(conn, () => {
    conn.prepare("UPDATE scenes SET idx = idx + 1 WHERE project_id = ? AND idx > ?").run(projectId, afterIdx);
    conn
      .prepare(
        `INSERT INTO scenes (id,project_id,idx,text,duration_ms,visual_prompt,transition,motion,style_override,notes,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(id, projectId, afterIdx + 1, scene.text, Math.round(scene.durationMs), scene.visualPrompt ?? "", scene.transition ?? "crossfade", scene.motion ?? "zoom-in", scene.styleOverride ?? null, scene.notes ?? "", Date.now());
  });
  return id;
}

export function normalizeSceneIndexes(projectId: string, db?: DB) {
  const conn = d(db);
  const rows = conn.prepare("SELECT id FROM scenes WHERE project_id = ? ORDER BY idx ASC").all(projectId) as Row[];
  tx(conn, () => {
    const upd = conn.prepare("UPDATE scenes SET idx = ? WHERE id = ?");
    rows.forEach((r, i) => upd.run(i, r.id as string));
  });
}

/* ------------------------------ assets ------------------------------ */

function rowToAsset(r: Row): Asset {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    kind: r.kind as AssetKind,
    relPath: r.rel_path as string,
    mime: r.mime as string,
    bytes: r.bytes as number,
    meta: parse<Record<string, unknown>>(r.meta_json, {}),
    createdAt: r.created_at as number,
  };
}

export function addAsset(
  a: { id?: string; projectId: string; kind: AssetKind; relPath: string; mime: string; bytes: number; meta?: Record<string, unknown> },
  db?: DB,
): Asset {
  const id = a.id ?? newId("ast");
  d(db)
    .prepare(`INSERT INTO assets (id,project_id,kind,rel_path,mime,bytes,meta_json,created_at) VALUES (?,?,?,?,?,?,?,?)`)
    .run(id, a.projectId, a.kind, a.relPath, a.mime, a.bytes, JSON.stringify(a.meta ?? {}), Date.now());
  return getAsset(id, db)!;
}

export function getAsset(id: string, db?: DB): Asset | null {
  const r = plain(d(db).prepare("SELECT * FROM assets WHERE id = ?").get(id));
  return r ? rowToAsset(r) : null;
}

export function listAssets(projectId: string, kind?: AssetKind, db?: DB): Asset[] {
  const rows = kind
    ? d(db).prepare("SELECT * FROM assets WHERE project_id = ? AND kind = ? ORDER BY created_at ASC").all(projectId, kind)
    : d(db).prepare("SELECT * FROM assets WHERE project_id = ? ORDER BY created_at ASC").all(projectId);
  return (rows as Row[]).map((r) => rowToAsset({ ...r }));
}

export function deleteAsset(id: string, db?: DB) {
  d(db).prepare("DELETE FROM assets WHERE id = ?").run(id);
}

/* ------------------------------- jobs ------------------------------- */

function rowToJob(r: Row): Job {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    type: r.type as JobType,
    status: r.status as JobStatus,
    step: (r.step as string) ?? null,
    progress: r.progress as number,
    message: (r.message as string) ?? null,
    payload: parse<Record<string, unknown>>(r.payload_json, {}),
    error: (r.error as string) ?? null,
    attempts: r.attempts as number,
    cancelRequested: !!r.cancel_requested,
    spentCents: r.spent_cents as number,
    maxSpendCents: (r.max_spend_cents as number) ?? null,
    batchId: (r.batch_id as string) ?? null,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
    startedAt: (r.started_at as number) ?? null,
    finishedAt: (r.finished_at as number) ?? null,
  };
}

export function createJob(
  j: { projectId: string; type: JobType; payload?: Record<string, unknown>; maxSpendCents?: number | null; batchId?: string | null },
  db?: DB,
): Job {
  const id = newId("job");
  const now = Date.now();
  d(db)
    .prepare(
      `INSERT INTO jobs (id,project_id,type,status,payload_json,max_spend_cents,batch_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, j.projectId, j.type, "queued", JSON.stringify(j.payload ?? {}), j.maxSpendCents ?? null, j.batchId ?? null, now, now);
  return getJob(id, db)!;
}

export function getJob(id: string, db?: DB): Job | null {
  const r = plain(d(db).prepare("SELECT * FROM jobs WHERE id = ?").get(id));
  return r ? rowToJob(r) : null;
}

export function activeJobFor(projectId: string, db?: DB): Job | null {
  const r = plain(
    d(db)
      .prepare("SELECT * FROM jobs WHERE project_id = ? AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1")
      .get(projectId),
  );
  return r ? rowToJob(r) : null;
}

export function lastJobFor(projectId: string, db?: DB): Job | null {
  const r = plain(d(db).prepare("SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1").get(projectId));
  return r ? rowToJob(r) : null;
}

export function listJobs(projectId: string, limit = 10, db?: DB): Job[] {
  return (d(db).prepare("SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?").all(projectId, limit) as Row[]).map((r) => rowToJob({ ...r }));
}

export type JobPatch = Partial<{
  status: JobStatus;
  step: string | null;
  progress: number;
  message: string | null;
  error: string | null;
  attempts: number;
  cancelRequested: boolean;
  spentCents: number;
  startedAt: number | null;
  finishedAt: number | null;
}>;

export function patchJob(id: string, patch: JobPatch, db?: DB) {
  const cols: Record<string, string> = {
    status: "status", step: "step", progress: "progress", message: "message", error: "error",
    attempts: "attempts", cancelRequested: "cancel_requested", spentCents: "spent_cents",
    startedAt: "started_at", finishedAt: "finished_at",
  };
  const sets: string[] = [];
  const args: SqlValue[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    sets.push(`${cols[k]} = ?`);
    args.push(typeof v === "boolean" ? (v ? 1 : 0) : (v as SqlValue));
  }
  if (!sets.length) return;
  sets.push("updated_at = ?");
  args.push(Date.now(), id);
  d(db).prepare(`UPDATE jobs SET ${sets.join(", ")} WHERE id = ?`).run(...args);
}

export function heartbeat(id: string, db?: DB) {
  d(db).prepare("UPDATE jobs SET heartbeat_at = ? WHERE id = ?").run(Date.now(), id);
}

export function isCancelRequested(id: string, db?: DB): boolean {
  const r = d(db).prepare("SELECT cancel_requested FROM jobs WHERE id = ?").get(id) as Row | undefined;
  return !!r?.cancel_requested;
}

export function requestCancel(id: string, db?: DB) {
  const conn = d(db);
  const job = getJob(id, db);
  if (!job) return;
  if (job.status === "queued") {
    patchJob(id, { status: "cancelled", cancelRequested: true, finishedAt: Date.now(), message: "Cancelled before start" }, db);
    return;
  }
  conn.prepare("UPDATE jobs SET cancel_requested = 1, updated_at = ? WHERE id = ?").run(Date.now(), id);
}

/** Atomically moves the oldest queued job to running. */
export function claimNextJob(db?: DB): Job | null {
  const r = plain(
    d(db)
      .prepare(
        `UPDATE jobs SET status='running', started_at = COALESCE(started_at, ?), heartbeat_at = ?, attempts = attempts + 1, updated_at = ?
         WHERE id = (
           SELECT j.id FROM jobs j WHERE j.status = 'queued'
             AND (j.batch_id IS NULL OR (SELECT COUNT(*) FROM jobs r WHERE r.batch_id = j.batch_id AND r.status = 'running')
                   < COALESCE((SELECT max_parallel FROM batches b WHERE b.id = j.batch_id), 1000000))
           ORDER BY j.created_at ASC LIMIT 1) RETURNING *`,
      )
      .get(Date.now(), Date.now(), Date.now()),
  );
  return r ? rowToJob(r) : null;
}

export function requeueInterruptedJobs(db?: DB): Job[] {
  const rows = d(db).prepare("SELECT * FROM jobs WHERE status = 'running'").all() as Row[];
  const out: Job[] = [];
  for (const r of rows) {
    const id = r.id as string;
    const cancelled = !!r.cancel_requested;
    d(db)
      .prepare("UPDATE jobs SET status = ?, message = ?, updated_at = ?, finished_at = ? WHERE id = ?")
      .run(cancelled ? "cancelled" : "queued", cancelled ? "Cancelled while worker was offline" : "Resumed after worker restart", Date.now(), cancelled ? Date.now() : null, id);
    d(db).prepare("UPDATE job_steps SET status = 'pending' WHERE job_id = ? AND status = 'running'").run(id);
    out.push(getJob(id, db)!);
  }
  return out;
}

export function countRunningJobs(db?: DB): number {
  const r = d(db).prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'running'").get() as Row;
  return r.n as number;
}

function rowToStep(r: Row): JobStep {
  return {
    id: r.id as string,
    jobId: r.job_id as string,
    name: r.name as string,
    status: r.status as JobStep["status"],
    attempts: r.attempts as number,
    detail: (r.detail as string) ?? null,
    error: (r.error as string) ?? null,
    startedAt: (r.started_at as number) ?? null,
    finishedAt: (r.finished_at as number) ?? null,
  };
}

export function getJobStep(jobId: string, name: string, db?: DB): JobStep | null {
  const r = plain(d(db).prepare("SELECT * FROM job_steps WHERE job_id = ? AND name = ?").get(jobId, name));
  return r ? rowToStep(r) : null;
}

export function listJobSteps(jobId: string, db?: DB): JobStep[] {
  return (d(db).prepare("SELECT * FROM job_steps WHERE job_id = ? ORDER BY started_at IS NULL, started_at ASC, rowid ASC").all(jobId) as Row[]).map((r) => rowToStep({ ...r }));
}

export function upsertJobStep(
  jobId: string,
  name: string,
  patch: Partial<Pick<JobStep, "status" | "detail" | "error">> & { bumpAttempt?: boolean },
  db?: DB,
) {
  const conn = d(db);
  const existing = getJobStep(jobId, name, db);
  const now = Date.now();
  if (!existing) {
    conn
      .prepare(`INSERT INTO job_steps (id,job_id,name,status,attempts,detail,error,started_at,finished_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(newId("stp"), jobId, name, patch.status ?? "pending", patch.bumpAttempt ? 1 : 0, patch.detail ?? null, patch.error ?? null, patch.status === "running" ? now : null, patch.status === "done" || patch.status === "failed" || patch.status === "skipped" ? now : null);
    return;
  }
  const status = patch.status ?? existing.status;
  conn
    .prepare(`UPDATE job_steps SET status = ?, attempts = attempts + ?, detail = ?, error = ?, started_at = ?, finished_at = ? WHERE id = ?`)
    .run(
      status,
      patch.bumpAttempt ? 1 : 0,
      patch.detail !== undefined ? patch.detail : existing.detail,
      patch.error !== undefined ? patch.error : existing.error,
      status === "running" ? now : existing.startedAt,
      ["done", "failed", "skipped"].includes(status) ? now : null,
      existing.id,
    );
}

export function logJob(jobId: string, level: LogEntry["level"], message: string, db?: DB) {
  d(db).prepare("INSERT INTO job_logs (job_id, ts, level, message) VALUES (?,?,?,?)").run(jobId, Date.now(), level, message.slice(0, 4000));
}

export function listLogs(jobId: string, limit = 200, db?: DB): LogEntry[] {
  const rows = d(db).prepare("SELECT * FROM job_logs WHERE job_id = ? ORDER BY id DESC LIMIT ?").all(jobId, limit) as Row[];
  return rows.reverse().map((r) => ({ id: r.id as number, jobId: r.job_id as string, ts: r.ts as number, level: r.level as LogEntry["level"], message: r.message as string }));
}

/* --------------------------- provider cache --------------------------- */

export interface ProviderCall {
  id: string;
  projectId: string | null;
  sceneId: string | null;
  provider: string;
  model: string;
  requestHash: string;
  params: Record<string, unknown>;
  outputAssetId: string | null;
  outputRelPath: string | null;
  units: number;
  unit: string;
  costUsd: number;
  costBasis: string;
  createdAt: number;
}

function rowToCall(r: Row): ProviderCall {
  return {
    id: r.id as string,
    projectId: (r.project_id as string) ?? null,
    sceneId: (r.scene_id as string) ?? null,
    provider: r.provider as string,
    model: r.model as string,
    requestHash: r.request_hash as string,
    params: parse<Record<string, unknown>>(r.params_json, {}),
    outputAssetId: (r.output_asset_id as string) ?? null,
    outputRelPath: (r.output_rel_path as string) ?? null,
    units: r.units as number,
    unit: r.unit as string,
    costUsd: r.cost_usd as number,
    costBasis: r.cost_basis as string,
    createdAt: r.created_at as number,
  };
}

export function findProviderCall(provider: string, model: string, requestHash: string, db?: DB): ProviderCall | null {
  const r = plain(d(db).prepare("SELECT * FROM provider_calls WHERE provider = ? AND model = ? AND request_hash = ?").get(provider, model, requestHash));
  return r ? rowToCall(r) : null;
}

export function saveProviderCall(c: Omit<ProviderCall, "id" | "createdAt"> & { id?: string }, db?: DB): ProviderCall {
  const id = c.id ?? newId("call");
  d(db)
    .prepare(
      `INSERT OR REPLACE INTO provider_calls (id,project_id,scene_id,provider,model,request_hash,params_json,output_asset_id,output_rel_path,units,unit,cost_usd,cost_basis,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, c.projectId, c.sceneId, c.provider, c.model, c.requestHash, JSON.stringify(c.params), c.outputAssetId, c.outputRelPath, c.units, c.unit, c.costUsd, c.costBasis, Date.now());
  return findProviderCall(c.provider, c.model, c.requestHash, db)!;
}

export function listProviderCalls(projectId: string, db?: DB): ProviderCall[] {
  return (d(db).prepare("SELECT * FROM provider_calls WHERE project_id = ? ORDER BY created_at ASC").all(projectId) as Row[]).map((r) => rowToCall({ ...r }));
}

/* ---------------------------- script versions ---------------------------- */

export interface ScriptVersion {
  id: string;
  projectId: string;
  kind: string;
  label: string;
  text: string;
  createdAt: number;
}

export function addScriptVersion(projectId: string, kind: string, label: string, text: string, db?: DB): ScriptVersion {
  const id = newId("ver");
  d(db).prepare("INSERT INTO script_versions (id,project_id,kind,label,text,created_at) VALUES (?,?,?,?,?,?)").run(id, projectId, kind, label, text, Date.now());
  return { id, projectId, kind, label, text, createdAt: Date.now() };
}

export function listScriptVersions(projectId: string, db?: DB): ScriptVersion[] {
  return (d(db).prepare("SELECT * FROM script_versions WHERE project_id = ? ORDER BY created_at DESC LIMIT 30").all(projectId) as Row[]).map((r) => ({
    id: r.id as string, projectId: r.project_id as string, kind: r.kind as string, label: r.label as string, text: r.text as string, createdAt: r.created_at as number,
  }));
}

export function getScriptVersion(id: string, db?: DB): ScriptVersion | null {
  const r = plain(d(db).prepare("SELECT * FROM script_versions WHERE id = ?").get(id));
  return r ? { id: r.id as string, projectId: r.project_id as string, kind: r.kind as string, label: r.label as string, text: r.text as string, createdAt: r.created_at as number } : null;
}

/* ------------------------------ settings ------------------------------ */

export function getSettings(db?: DB): AppSettings {
  const r = plain(d(db).prepare("SELECT value_json FROM settings WHERE key = 'app'").get());
  const stored = parse<Record<string, unknown>>(r?.value_json, {});
  const merged = deepMerge(DEFAULT_SETTINGS as unknown as Record<string, unknown>, stored);
  const parsed = AppSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export function saveSettings(next: AppSettings, db?: DB): AppSettings {
  const valid = AppSettingsSchema.parse(next);
  d(db).prepare("INSERT INTO settings (key, value_json) VALUES ('app', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json").run(JSON.stringify(valid));
  return valid;
}

/* ------------------------------ onboarding ------------------------------ */

export interface OnboardingState {
  completed: boolean;
  completedAt: number | null;
}

export function getOnboarding(db?: DB): OnboardingState {
  const r = plain(d(db).prepare("SELECT value_json FROM settings WHERE key = 'onboarding'").get());
  const stored = parse<Partial<OnboardingState> | null>(r?.value_json, null);
  return { completed: stored?.completed === true, completedAt: typeof stored?.completedAt === "number" ? stored.completedAt : null };
}

export function setOnboarding(next: { completed: boolean }, db?: DB): OnboardingState {
  const state: OnboardingState = { completed: next.completed, completedAt: next.completed ? Date.now() : null };
  d(db).prepare("INSERT INTO settings (key, value_json) VALUES ('onboarding', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json").run(JSON.stringify(state));
  return state;
}

function deepMerge(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    if (v && typeof v === "object" && !Array.isArray(v) && b && typeof b === "object" && !Array.isArray(b)) {
      out[k] = deepMerge(b as Record<string, unknown>, v as Record<string, unknown>);
    } else if (v !== undefined) out[k] = v;
  }
  return out;
}

/* ------------------------------ worker status ------------------------------ */

export interface WorkerStatus {
  pid: number;
  ts: number;
  running: number;
  startedAt: number;
}

export function setWorkerStatus(status: WorkerStatus, db?: DB) {
  d(db).prepare("INSERT INTO settings (key, value_json) VALUES ('worker', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json").run(JSON.stringify(status));
}

export function getWorkerStatus(db?: DB): (WorkerStatus & { alive: boolean }) | null {
  const r = plain(d(db).prepare("SELECT value_json FROM settings WHERE key = 'worker'").get());
  const s = parse<WorkerStatus | null>(r?.value_json, null);
  if (!s) return null;
  return { ...s, alive: Date.now() - s.ts < 10000 };
}


/* -------------------------------- batches -------------------------------- */

export interface BatchRecord {
  id: string;
  name: string;
  status: string;
  maxParallel: number;
  maxSpendCents: number | null;
  totalEstimateUsd: number;
  createdAt: number;
  updatedAt: number;
}

function rowToBatch(r: Row): BatchRecord {
  return {
    id: r.id as string,
    name: r.name as string,
    status: r.status as string,
    maxParallel: r.max_parallel as number,
    maxSpendCents: (r.max_spend_cents as number) ?? null,
    totalEstimateUsd: r.total_estimate_usd as number,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
  };
}

export function createBatchRow(b: { id: string; name: string; maxParallel: number; maxSpendCents: number | null; totalEstimateUsd: number }, db?: DB): BatchRecord {
  const now = Date.now();
  d(db).prepare("INSERT INTO batches (id,name,status,max_parallel,max_spend_cents,total_estimate_usd,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").run(b.id, b.name, "active", b.maxParallel, b.maxSpendCents, b.totalEstimateUsd, now, now);
  return getBatchRow(b.id, db)!;
}

export function getBatchRow(id: string, db?: DB): BatchRecord | null {
  const r = plain(d(db).prepare("SELECT * FROM batches WHERE id = ?").get(id));
  return r ? rowToBatch(r) : null;
}

export function listBatchRows(db?: DB): BatchRecord[] {
  return (d(db).prepare("SELECT * FROM batches ORDER BY created_at DESC LIMIT 50").all() as Row[]).map((r) => rowToBatch({ ...r }));
}

export function batchSpentCents(batchId: string, exceptJobId?: string, db?: DB): number {
  const r = d(db).prepare("SELECT COALESCE(SUM(spent_cents), 0) AS s FROM jobs WHERE batch_id = ? AND id != ?").get(batchId, exceptJobId ?? "") as Row;
  return r.s as number;
}

export function listBatchJobs(batchId: string, db?: DB): Job[] {
  return (d(db).prepare("SELECT * FROM jobs WHERE batch_id = ? ORDER BY created_at DESC").all(batchId) as Row[]).map((r) => rowToJob({ ...r }));
}
