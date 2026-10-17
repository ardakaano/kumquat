import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".json": "application/json",
  ".srt": "application/x-subrip",
  ".zip": "application/zip",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export function mimeFor(file: string) {
  return MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

export type ByteRange = { start: number; end: number } | "invalid" | null;

export function parseRange(header: string | null | undefined, size: number): ByteRange {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return "invalid";
  let start: number;
  let end: number;
  if (m[1] === "" && m[2] !== "") {
    const n = Number(m[2]);
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return "invalid";
  return { start, end };
}

export function serveFileResponse(
  file: string,
  req: Request,
  opts: { download?: string; cache?: string; extraHeaders?: Record<string, string> } = {},
): Response {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error("not a file");
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const headers: Record<string, string> = {
    "content-type": mimeFor(file),
    "accept-ranges": "bytes",
    "cache-control": opts.cache ?? "private, max-age=0, must-revalidate",
    "x-content-type-options": "nosniff",
    ...opts.extraHeaders,
  };
  if (opts.download) headers["content-disposition"] = `attachment; filename="${opts.download.replace(/[^\w.\- ]+/g, "_")}"`;

  const range = parseRange(req.headers.get("range"), stat.size);
  if (range === "invalid") return new Response("Range not satisfiable", { status: 416, headers: { "content-range": `bytes */${stat.size}` } });
  if (range) {
    headers["content-range"] = `bytes ${range.start}-${range.end}/${stat.size}`;
    headers["content-length"] = String(range.end - range.start + 1);
    const stream = Readable.toWeb(fs.createReadStream(file, { start: range.start, end: range.end })) as ReadableStream;
    return new Response(req.method === "HEAD" ? null : stream, { status: 206, headers });
  }
  headers["content-length"] = String(stat.size);
  const stream = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(req.method === "HEAD" ? null : stream, { status: 200, headers });
}

export function isLocalHost(host: string | null) {
  if (!host) return false;
  const h = host.toLowerCase().replace(/:\d+$/, "");
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1";
}
