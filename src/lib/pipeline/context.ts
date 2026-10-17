import { getDb, type DB } from "../db";
import {
  getProject,
  getSettings,
  heartbeat,
  isCancelRequested,
  listScenes,
  logJob,
  patchJob,
  patchProject,
  getJob,
} from "../db/repo";
import { redact } from "../providers/types";
import type { AppSettings, Job, Project, ProjectStatus, Scene } from "@/shared/types";

export class CancelledError extends Error {
  constructor() {
    super("Job cancelled");
    this.name = "CancelledError";
  }
}

export class BudgetError extends Error {
  constructor(
    message: string,
    public readonly spentCents: number,
    public readonly maxCents: number,
  ) {
    super(message);
    this.name = "BudgetError";
  }
}

export interface JobContext {
  job: Job;
  db: DB;
  projectId: string;
  settings: AppSettings;
  signal: AbortSignal;
  project(): Project;
  scenes(): Scene[];
  log(level: "info" | "warn" | "error", message: string): void;
  progress(step: string, fraction: number, message?: string): void;
  setStatus(status: ProjectStatus): void;
  checkpoint(): void;
  assertBudget(estimatedUsd: number, label: string): void;
  charge(usd: number): void;
  spentCents(): number;
  dispose(): void;
}

export function createJobContext(jobId: string, db: DB = getDb()): JobContext {
  const job = getJob(jobId, db)!;
  const controller = new AbortController();
  const settings = getSettings(db);
  let spent = job.spentCents;
  const poll = setInterval(() => {
    heartbeat(jobId, db);
    if (isCancelRequested(jobId, db) && !controller.signal.aborted) controller.abort();
  }, 1000);

  const ctx: JobContext = {
    job,
    db,
    projectId: job.projectId,
    settings,
    signal: controller.signal,
    project() {
      const p = getProject(job.projectId, db);
      if (!p) throw new Error("Project was deleted");
      return p;
    },
    scenes() {
      return listScenes(job.projectId, db);
    },
    log(level, message) {
      logJob(jobId, level, redact(message), db);
    },
    progress(step, fraction, message) {
      patchJob(jobId, { step, progress: Math.max(0, Math.min(1, fraction)), message: message ?? null }, db);
    },
    setStatus(status) {
      patchProject(job.projectId, { status }, db);
    },
    checkpoint() {
      if (controller.signal.aborted || isCancelRequested(jobId, db)) throw new CancelledError();
    },
    assertBudget(estimatedUsd, label) {
      const max = job.maxSpendCents;
      if (max == null) return;
      const projected = spent + estimatedUsd * 100;
      if (projected > max + 1e-6) {
        throw new BudgetError(
          `Spend ceiling reached before ${label}: ${spent.toFixed(1)}¢ spent, next call ≈ ${(estimatedUsd * 100).toFixed(1)}¢, ceiling ${max}¢. Raise the ceiling to continue.`,
          spent,
          max,
        );
      }
    },
    charge(usd) {
      spent += usd * 100;
      patchJob(jobId, { spentCents: Number(spent.toFixed(3)) }, db);
    },
    spentCents() {
      return spent;
    },
    dispose() {
      clearInterval(poll);
    },
  };
  return ctx;
}
