import crypto from "node:crypto";
import fs from "node:fs";
import { ProviderError } from "../providers/types";

export function sha256(input: string | Buffer): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function fileSha256(file: string): string {
  return sha256(fs.readFileSync(file));
}

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Aborted"));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new Error("Aborted"));
    }, { once: true });
  });

export interface RetryOptions {
  attempts?: number;
  baseMs?: number;
  maxMs?: number;
  signal?: AbortSignal;
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
}

/** Bounded retries with exponential backoff and jitter; only retryable provider errors are retried. */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const attempts = opts.attempts ?? 3;
  let last: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn(i);
    } catch (e) {
      last = e;
      const retryable = e instanceof ProviderError ? e.retryable : false;
      if (opts.signal?.aborted || !retryable || i === attempts) throw e;
      const delay = Math.min(opts.maxMs ?? 20000, (opts.baseMs ?? 1500) * 2 ** (i - 1)) * (0.75 + Math.random() * 0.5);
      opts.onRetry?.(e, i, delay);
      await sleep(delay, opts.signal);
    }
  }
  throw last;
}

export function limiter(concurrency: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  const next = () => {
    active--;
    queue.shift()?.();
  };
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= concurrency) await new Promise<void>((r) => queue.push(r));
    active++;
    try {
      return await fn();
    } finally {
      next();
    }
  };
}

export function fileExists(file: string | null | undefined): file is string {
  return !!file && fs.existsSync(file);
}
