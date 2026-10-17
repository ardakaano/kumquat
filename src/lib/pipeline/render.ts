import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { getAsset } from "../db/repo";
import { CACHE_DIR, PUBLIC_DIR, ROOT_DIR, ensureDir, safeProjectPath } from "../paths";
import { mimeFor, parseRange } from "../http/serveFile";
import type { JobContext } from "./context";
import { CancelledError } from "./context";
import { buildRenderProps, type RenderProps } from "@/shared/render";

function sourcesHash() {
  const h = crypto.createHash("sha1");
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|css)$/.test(e.name)) h.update(p).update(String(fs.statSync(p).size)).update(fs.readFileSync(p));
    }
  };
  walk(path.join(ROOT_DIR, "src/remotion"));
  walk(path.join(ROOT_DIR, "src/shared"));
  h.update(fs.readFileSync(path.join(ROOT_DIR, "node_modules/remotion/package.json")));
  return h.digest("hex").slice(0, 12);
}

let bundleCache: { hash: string; dir: string } | null = null;

export async function getServeUrl(log: (m: string) => void): Promise<string> {
  const hash = sourcesHash();
  if (bundleCache?.hash === hash && fs.existsSync(path.join(bundleCache.dir, "index.html"))) return bundleCache.dir;
  const dir = path.join(CACHE_DIR, `remotion-bundle-${hash}`);
  if (!fs.existsSync(path.join(dir, "index.html"))) {
    log("Bundling the Remotion composition (first render after a code change takes ~20s)");
    const { bundle } = await import("@remotion/bundler");
    ensureDir(CACHE_DIR);
    await bundle({ entryPoint: path.join(ROOT_DIR, "src/remotion/index.ts"), outDir: dir });
    for (const old of fs.readdirSync(CACHE_DIR)) {
      if (old.startsWith("remotion-bundle-") && old !== `remotion-bundle-${hash}`) fs.rmSync(path.join(CACHE_DIR, old), { recursive: true, force: true });
    }
  }
  bundleCache = { hash, dir };
  return dir;
}

export interface AssetServer {
  baseUrl: string;
  close(): Promise<void>;
}

/** Loopback-only, token-guarded file server so the headless browser can read project assets. */
export async function startAssetServer(projectId: string): Promise<AssetServer> {
  const token = crypto.randomBytes(12).toString("hex");
  const prefix = `/${token}`;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const send = (status: number, body = "") => {
      res.writeHead(status, { "content-type": "text/plain", "access-control-allow-origin": "*" });
      res.end(body);
    };
    if (!url.pathname.startsWith(prefix + "/")) return send(403, "Forbidden");
    const rest = decodeURIComponent(url.pathname.slice(prefix.length + 1));
    let file: string | null = null;
    if (rest.startsWith("media/")) {
      const asset = getAsset(rest.slice(6));
      if (asset && asset.projectId === projectId) file = safeProjectPath(projectId, asset.relPath);
    } else if (rest.startsWith("fonts/") || rest.startsWith("textures/")) {
      const full = path.resolve(PUBLIC_DIR, rest);
      if (full.startsWith(path.join(PUBLIC_DIR, path.sep))) file = full;
    }
    if (!file || !fs.existsSync(file)) return send(404, "Not found");
    const size = fs.statSync(file).size;
    const range = parseRange(req.headers.range, size);
    const headers: http.OutgoingHttpHeaders = { "content-type": mimeFor(file), "accept-ranges": "bytes", "access-control-allow-origin": "*", "cache-control": "no-store" };
    if (range === "invalid") {
      res.writeHead(416, { "content-range": `bytes */${size}` });
      return res.end();
    }
    if (range) {
      res.writeHead(206, { ...headers, "content-range": `bytes ${range.start}-${range.end}/${size}`, "content-length": range.end - range.start + 1 });
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(file, { start: range.start, end: range.end }).pipe(res);
    } else {
      res.writeHead(200, { ...headers, "content-length": size });
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(file).pipe(res);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return {
    baseUrl: `http://127.0.0.1:${port}${prefix}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export interface RenderOutcome {
  outPath: string;
  props: RenderProps;
}

export interface RenderOptions {
  frameRange?: [number, number];
  crf?: number;
  grainScale?: number;
  gl?: "angle" | "swangle" | "egl" | "swiftshader" | "vulkan" | "angle-egl";
}

export async function renderWithRemotion(ctx: JobContext, outPath: string, options: RenderOptions = {}): Promise<RenderOutcome> {
  const project = ctx.project();
  const scenes = ctx.scenes();
  const settings = ctx.settings;
  const narration = project.audio?.normalizedAssetId ?? null;
  if (!narration) throw new Error("Narration audio is missing; run the audio step first.");
  const music = project.options.music.enabled ? project.options.music.assetId : null;

  const { selectComposition, renderMedia, makeCancelSignal, ensureBrowser } = await import("@remotion/renderer");
  ctx.progress("render", 0, "Preparing the renderer");
  await ensureBrowser({ logLevel: "warn" });
  const serveUrl = await getServeUrl((m) => ctx.log("info", m));
  const assets = await startAssetServer(project.id);
  const { cancelSignal, cancel } = makeCancelSignal();
  const onAbort = () => cancel();
  ctx.signal.addEventListener("abort", onAbort, { once: true });
  try {
    ctx.checkpoint();
    const props = buildRenderProps({
      project,
      scenes,
      settings,
      media: {
        baseUrl: assets.baseUrl,
        image: (id) => `${assets.baseUrl}/media/${id}`,
        narration: () => `${assets.baseUrl}/media/${narration}`,
        music: () => (music ? `${assets.baseUrl}/media/${music}` : null),
      },
    });
    if (options.grainScale !== undefined) props.grainScale = options.grainScale;
    const composition = await selectComposition({ serveUrl, id: "Frameflow", inputProps: props as unknown as Record<string, unknown>, logLevel: "warn" });
    const concurrency = settings.output.renderConcurrency || Math.max(2, Math.floor(os.cpus().length * 0.6));
    ctx.log("info", `Rendering ${composition.durationInFrames} frames at ${composition.width}×${composition.height}, concurrency ${concurrency}`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    let lastLogged = -1;
    await renderMedia({
      composition,
      serveUrl,
      codec: "h264",
      audioCodec: "aac",
      pixelFormat: "yuv420p",
      crf: options.crf ?? settings.output.crf,
      frameRange: options.frameRange ?? null,
      chromiumOptions: { gl: options.gl ?? (process.env.FRAMEFLOW_GL as RenderOptions["gl"]) ?? "angle" },
      outputLocation: outPath,
      inputProps: props as unknown as Record<string, unknown>,
      concurrency,
      cancelSignal,
      overwrite: true,
      logLevel: "warn",
      timeoutInMilliseconds: 120000,
      onProgress: ({ progress, renderedFrames }) => {
        ctx.progress("render", progress, `Rendered ${renderedFrames} of ${composition.durationInFrames} frames`);
        const pct = Math.floor(progress * 10);
        if (pct !== lastLogged) {
          lastLogged = pct;
          ctx.log("info", `Render ${pct * 10}%`);
        }
      },
    });
    return { outPath, props };
  } catch (e) {
    if (ctx.signal.aborted) throw new CancelledError();
    throw e;
  } finally {
    ctx.signal.removeEventListener("abort", onAbort);
    await assets.close();
  }
}
