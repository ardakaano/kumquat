import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { fal } from "@fal-ai/client";
import { CACHE_DIR, ensureDir } from "../paths";
import { errorFromStatus, networkError, withTimeout } from "./http";
import {
  ProviderError,
  redact,
  type AnimateRequest,
  type AnimateResult,
  type ImageProvider,
  type ImageRequest,
  type ImageResult,
} from "./types";

export interface FalConfig {
  apiKey?: string;
  imageUsd: number;
  videoPerSecondUsd: number;
  subscribe?: (model: string, opts: { input: Record<string, unknown>; abortSignal?: AbortSignal }) => Promise<{ data: unknown; requestId: string }>;
  fetchImpl?: typeof fetch;
}

interface FalImage {
  url: string;
  width?: number;
  height?: number;
  content_type?: string;
}

const usesNegativePrompt = (model: string) => !/flux/i.test(model);

/** Fields a model declares in its public OpenAPI input schema. Cached on disk; null when it cannot be read. */
const memory = new Map<string, Set<string> | null>();

async function declaredInputs(model: string, f: typeof fetch): Promise<Set<string> | null> {
  if (memory.has(model)) return memory.get(model) ?? null;
  const file = path.join(CACHE_DIR, "fal-schemas", `${model.replace(/[^A-Za-z0-9._-]+/g, "_")}.json`);
  try {
    const cached = JSON.parse(fs.readFileSync(file, "utf8")) as { keys: string[]; at: number };
    if (Date.now() - cached.at < 7 * 86400_000) {
      const keys = new Set(cached.keys);
      memory.set(model, keys);
      return keys;
    }
  } catch {
    /* not cached */
  }
  try {
    const res = await f(`https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=${encodeURIComponent(model)}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as { components?: { schemas?: Record<string, { properties?: Record<string, unknown> }> } };
    const schemas = json.components?.schemas ?? {};
    const name = Object.keys(schemas).find((k) => /Input$/.test(k));
    const keys = Object.keys(schemas[name ?? ""]?.properties ?? {});
    if (!keys.length) throw new Error("no input schema");
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, JSON.stringify({ keys, at: Date.now() }));
    const set = new Set(keys);
    memory.set(model, set);
    return set;
  } catch {
    return null;
  }
}

/** Builds the request from what the model actually accepts, so one adapter serves many models. */
export function shapeInput(req: Pick<ImageRequest, "prompt" | "negativePrompt" | "width" | "height" | "seed" | "model">, declared: Set<string> | null): Record<string, unknown> {
  const has = (k: string) => (declared ? declared.has(k) : ["prompt", "image_size", "num_images", "seed", "enable_safety_checker", "output_format"].includes(k) || (k === "negative_prompt" && usesNegativePrompt(req.model)));
  const input: Record<string, unknown> = {};
  const negative = req.negativePrompt?.trim();
  input.prompt = has("negative_prompt") || !negative ? req.prompt : `${req.prompt}. Avoid: ${negative}.`;
  if (has("negative_prompt") && negative) input.negative_prompt = negative;
  if (has("image_size")) input.image_size = { width: req.width, height: req.height };
  else if (has("aspect_ratio")) {
    input.aspect_ratio = req.height >= req.width ? "9:16" : "16:9";
    if (has("resolution")) input.resolution = "1K";
  }
  if (has("num_images")) input.num_images = 1;
  if (has("seed")) input.seed = req.seed;
  if (has("enable_safety_checker")) input.enable_safety_checker = true;
  if (has("output_format")) input.output_format = "png";
  // Models that bill by quality default to the most expensive tier; never let that happen silently.
  if (has("quality")) input.quality = "medium";
  return input;
}
const acceptsImageUrl = (model: string) => /(kontext|redux|image-to-image|\/edit)/i.test(model);

function mapFalError(e: unknown): ProviderError {
  if (e instanceof ProviderError) return e;
  const err = e as { status?: number; body?: unknown; message?: string; name?: string };
  if (typeof err?.status === "number") {
    const body = typeof err.body === "string" ? err.body : JSON.stringify(err.body ?? err.message ?? "");
    return errorFromStatus("fal.ai", err.status, body);
  }
  return networkError("fal.ai", e);
}

export class FalImageProvider implements ImageProvider {
  readonly id = "fal";
  constructor(private cfg: FalConfig) {}

  private configure() {
    const key = this.cfg.apiKey ?? process.env.FAL_KEY;
    if (!key) throw new ProviderError("FAL_KEY is not set. Add it to .env or enable DEMO mode.", this.id, "auth");
    fal.config({ credentials: key });
  }

  private async subscribe(model: string, input: Record<string, unknown>, signal?: AbortSignal) {
    if (this.cfg.subscribe) return this.cfg.subscribe(model, { input, abortSignal: signal });
    this.configure();
    const result = await fal.subscribe(model, { input, logs: false, abortSignal: signal } as never);
    return { data: result.data as unknown, requestId: result.requestId as string };
  }

  async generate(req: ImageRequest): Promise<ImageResult> {
    const declared = await declaredInputs(req.model, this.cfg.fetchImpl ?? fetch);
    const input = shapeInput(req, declared);

    let referencesUsed = 0;
    if (req.referenceImages?.length && acceptsImageUrl(req.model)) {
      this.configure();
      const ref = req.referenceImages[0];
      const url = await fal.storage.upload(new Blob([new Uint8Array(fs.readFileSync(ref.path))], { type: ref.mime }));
      input.image_url = url;
      referencesUsed = 1;
    }

    try {
      const { data, requestId } = await this.subscribe(req.model, input, withTimeout(req.signal, 240000));
      const images = (data as { images?: FalImage[] }).images ?? [];
      const first = images[0];
      if (!first?.url) throw new ProviderError("fal.ai returned no image (it may have been blocked by the safety checker).", this.id, "content_policy");
      const f = this.cfg.fetchImpl ?? fetch;
      const res = await f(first.url, { signal: withTimeout(req.signal, 120000) });
      if (!res.ok) throw errorFromStatus(this.id, res.status, await res.text());
      const bytes = Buffer.from(await res.arrayBuffer());
      const meta = await sharp(bytes).metadata();
      const mime = first.content_type ?? res.headers.get("content-type") ?? "image/png";
      return {
        bytes,
        mime,
        ext: mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png",
        width: meta.width ?? first.width ?? req.width,
        height: meta.height ?? first.height ?? req.height,
        model: req.model,
        seed: req.seed,
        params: { ...input, referencesUsed, referencesIgnored: Boolean(req.referenceImages?.length) && referencesUsed === 0 },
        requestId,
        costUsd: this.cfg.imageUsd,
        costBasis: "estimated",
      };
    } catch (e) {
      throw mapFalError(e);
    }
  }

  async animate(req: AnimateRequest): Promise<AnimateResult> {
    this.configure();
    try {
      const imageUrl = await fal.storage.upload(new Blob([new Uint8Array(fs.readFileSync(req.imagePath))], { type: "image/png" }));
      const input = { prompt: req.prompt, image_url: imageUrl, duration: String(Math.min(10, Math.max(3, Math.round(req.seconds)))) };
      const { data } = await this.subscribe(req.model, input, withTimeout(req.signal, 600000));
      const url = (data as { video?: { url?: string } }).video?.url;
      if (!url) throw new ProviderError("fal.ai returned no video.", this.id, "unknown");
      const f = this.cfg.fetchImpl ?? fetch;
      const res = await f(url, { signal: withTimeout(req.signal, 180000) });
      if (!res.ok) throw errorFromStatus(this.id, res.status, redact(await res.text()));
      return {
        bytes: Buffer.from(await res.arrayBuffer()),
        mime: "video/mp4",
        ext: "mp4",
        model: req.model,
        params: input,
        costUsd: this.cfg.videoPerSecondUsd * Number(input.duration),
        costBasis: "estimated",
      };
    } catch (e) {
      throw mapFalError(e);
    }
  }
}
