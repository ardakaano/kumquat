import type { DatabaseSync as DatabaseSyncType, SQLInputValue } from "node:sqlite";
import path from "node:path";
import { DATA_DIR, DB_PATH, ensureDataDirs } from "../paths";

type SqliteModule = typeof import("node:sqlite");
const sqlite = process.getBuiltinModule("node:sqlite") as SqliteModule;

export type DB = DatabaseSyncType;
export type SqlValue = SQLInputValue;

const SCHEMA_VERSION = 3;

const MIGRATIONS: Record<number, string> = {
  1: `
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  language TEXT NOT NULL,
  style TEXT NOT NULL,
  format TEXT NOT NULL,
  target_seconds INTEGER NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0,
  keep_script INTEGER NOT NULL DEFAULT 1,
  script_original TEXT NOT NULL DEFAULT '',
  script_text TEXT NOT NULL DEFAULT '',
  options_json TEXT NOT NULL,
  source_json TEXT NOT NULL DEFAULT '{}',
  audio_json TEXT,
  render_json TEXT,
  costs_json TEXT NOT NULL DEFAULT '{}',
  error TEXT,
  thumbnail_asset_id TEXT,
  final_duration_ms INTEGER,
  batch_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_projects_updated ON projects(updated_at DESC);

CREATE TABLE scenes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  text TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  visual_prompt TEXT NOT NULL DEFAULT '',
  transition TEXT NOT NULL DEFAULT 'crossfade',
  motion TEXT NOT NULL DEFAULT 'zoom-in',
  style_override TEXT,
  image_asset_id TEXT,
  image_status TEXT NOT NULL DEFAULT 'empty',
  image_hash TEXT,
  image_source TEXT,
  animate INTEGER NOT NULL DEFAULT 0,
  seed_bump INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  error TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_scenes_project ON scenes(project_id, idx);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_assets_project ON assets(project_id, kind);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  step TEXT,
  progress REAL NOT NULL DEFAULT 0,
  message TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  spent_cents REAL NOT NULL DEFAULT 0,
  max_spend_cents INTEGER,
  batch_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  heartbeat_at INTEGER
);
CREATE INDEX idx_jobs_status ON jobs(status, created_at);
CREATE INDEX idx_jobs_project ON jobs(project_id, created_at DESC);

CREATE TABLE job_steps (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  error TEXT,
  started_at INTEGER,
  finished_at INTEGER,
  UNIQUE(job_id, name)
);

CREATE TABLE job_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL
);
CREATE INDEX idx_logs_job ON job_logs(job_id, id);

CREATE TABLE provider_calls (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  scene_id TEXT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  params_json TEXT NOT NULL DEFAULT '{}',
  output_asset_id TEXT,
  output_rel_path TEXT,
  units REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT '',
  cost_usd REAL NOT NULL DEFAULT 0,
  cost_basis TEXT NOT NULL DEFAULT 'estimated',
  created_at INTEGER NOT NULL,
  UNIQUE(provider, model, request_hash)
);

CREATE TABLE script_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);

CREATE TABLE batches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  max_parallel INTEGER NOT NULL DEFAULT 1,
  max_spend_cents INTEGER,
  total_estimate_usd REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`,
  2: `
CREATE TABLE custom_styles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  preset_json TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_projects_style ON projects(style);
`,
  3: `
CREATE TABLE custom_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  template_json TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`,
};

function migrate(db: DB) {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  let version = row.user_version;
  while (version < SCHEMA_VERSION) {
    const next = version + 1;
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[next]);
      db.exec(`PRAGMA user_version = ${next}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    version = next;
  }
}

const g = globalThis as unknown as { __kumquatDb?: DB; __kumquatDbPath?: string };

export function getDb(): DB {
  if (g.__kumquatDb && g.__kumquatDbPath === DB_PATH) return g.__kumquatDb;
  ensureDataDirs();
  const db = new sqlite.DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 8000");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA synchronous = NORMAL");
  migrate(db);
  g.__kumquatDb = db;
  g.__kumquatDbPath = DB_PATH;
  return db;
}

/** Opens a throwaway database (tests). */
export function openDatabaseAt(file: string): DB {
  const db = new sqlite.DatabaseSync(file === ":memory:" ? file : path.resolve(file));
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 8000");
  migrate(db);
  return db;
}

export function tx<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export const DATA_ROOT = DATA_DIR;
