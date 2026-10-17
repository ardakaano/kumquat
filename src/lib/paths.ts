import fs from "node:fs";
import path from "node:path";

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ ROOT_DIR, process.env.FRAMEFLOW_DATA_DIR ?? "data");
export const DB_PATH = path.join(DATA_DIR, "frameflow.db");
export const PROJECTS_DIR = path.join(DATA_DIR, "projects");
export const BATCHES_DIR = path.join(DATA_DIR, "batches");
export const CACHE_DIR = path.join(DATA_DIR, "cache");
export const PUBLIC_DIR = path.join(ROOT_DIR, "public");

export const PROJECT_SUBDIRS = ["audio", "images", "render", "exports", "uploads", "references", "logs"] as const;
export type ProjectSubdir = (typeof PROJECT_SUBDIRS)[number];

export function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function projectDir(id: string) {
  if (!/^[a-z0-9][a-z0-9-]{2,80}$/.test(id)) throw new Error("Invalid project id");
  return path.join(PROJECTS_DIR, id);
}

export function ensureProjectDirs(id: string) {
  const dir = projectDir(id);
  for (const sub of PROJECT_SUBDIRS) ensureDir(path.join(dir, sub));
  return dir;
}

/** Resolve a project-relative path, refusing anything that escapes the project folder. */
export function safeProjectPath(id: string, rel: string) {
  const base = projectDir(id);
  const full = path.resolve(base, rel);
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error("Path escapes project folder");
  return full;
}

export function ensureDataDirs() {
  ensureDir(DATA_DIR);
  ensureDir(PROJECTS_DIR);
  ensureDir(BATCHES_DIR);
  ensureDir(CACHE_DIR);
}
