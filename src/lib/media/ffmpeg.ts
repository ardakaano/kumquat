import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
export const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

export interface RunOptions {
  signal?: AbortSignal;
  onStderr?: (chunk: string) => void;
  cwd?: string;
  input?: Buffer | string;
}

export class AbortedError extends Error {
  constructor(message = "Aborted") {
    super(message);
    this.name = "AbortedError";
  }
}

export function run(cmd: string, args: string[], opts: RunOptions = {}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new AbortedError());
    const child = spawn(/*turbopackIgnore: true*/ cmd, args, { cwd: opts.cwd, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const onAbort = () => {
      child.kill("SIGKILL");
      reject(new AbortedError());
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (c) => (stdout += c.toString()));
    child.stderr.on("data", (c) => {
      const s = c.toString();
      stderr = (stderr + s).slice(-20000);
      opts.onStderr?.(s);
    });
    child.on("error", (e) => {
      opts.signal?.removeEventListener("abort", onAbort);
      reject(e.message.includes("ENOENT") ? new Error(`${cmd} was not found. Install it (macOS: brew install ffmpeg) or set FFMPEG_PATH.`) : e);
    });
    child.on("close", (code) => {
      opts.signal?.removeEventListener("abort", onAbort);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(cmd)} exited with code ${code}: ${stderr.split("\n").slice(-6).join("\n")}`));
    });
    if (opts.input !== undefined) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

export interface ProbeStream {
  index: number;
  codec_type: "audio" | "video" | string;
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  nb_frames?: string;
  nb_read_frames?: string;
  pix_fmt?: string;
  sample_rate?: string;
  channels?: number;
  duration?: string;
  profile?: string;
}

export interface ProbeResult {
  format: { duration?: string; size?: string; format_name?: string; bit_rate?: string };
  streams: ProbeStream[];
}

export async function probe(file: string, opts: { countFrames?: boolean; signal?: AbortSignal } = {}): Promise<ProbeResult> {
  const args = ["-v", "error", "-print_format", "json", "-show_format", "-show_streams"];
  if (opts.countFrames) args.push("-count_frames");
  args.push(file);
  const { stdout } = await run(FFPROBE, args, { signal: opts.signal });
  return JSON.parse(stdout) as ProbeResult;
}

export async function mediaDurationMs(file: string): Promise<number> {
  const p = await probe(file);
  const d = Number(p.format.duration ?? p.streams.find((s) => s.duration)?.duration ?? 0);
  if (!Number.isFinite(d) || d <= 0) throw new Error(`Could not determine duration of ${path.basename(file)}`);
  return Math.round(d * 1000);
}

export async function toWav(input: string, output: string, opts: { sampleRate?: number; channels?: number; filter?: string; signal?: AbortSignal } = {}) {
  const args = ["-y", "-v", "error", "-i", input];
  if (opts.filter) args.push("-af", opts.filter);
  args.push("-ar", String(opts.sampleRate ?? 44100), "-ac", String(opts.channels ?? 1), "-c:a", "pcm_s16le", output);
  await run(FFMPEG, args, { signal: opts.signal });
}

export async function concatAudio(files: string[], output: string, signal?: AbortSignal) {
  const listFile = `${output}.list.txt`;
  fs.writeFileSync(listFile, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n"));
  try {
    await run(FFMPEG, ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-c:a", "pcm_s16le", output], { signal });
  } finally {
    fs.rmSync(listFile, { force: true });
  }
}

export async function trimSilenceAndPad(input: string, output: string, padMs: number, signal?: AbortSignal) {
  const trim = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03";
  const filter = `${trim},areverse,${trim},areverse,apad=pad_dur=${(padMs / 1000).toFixed(3)}`;
  await toWav(input, output, { filter, signal });
}

export async function makeSilence(output: string, ms: number, signal?: AbortSignal) {
  await run(FFMPEG, ["-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", (ms / 1000).toFixed(3), "-c:a", "pcm_s16le", output], { signal });
}

export interface LoudnessMeasure {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

/** Two-pass EBU R128 normalisation to -16 LUFS (suitable for short-form social video). */
export async function loudnorm(input: string, output: string, opts: { I?: number; TP?: number; LRA?: number; signal?: AbortSignal } = {}) {
  const I = opts.I ?? -16;
  const TP = opts.TP ?? -1.5;
  const LRA = opts.LRA ?? 11;
  const pass1 = await run(FFMPEG, ["-hide_banner", "-nostats", "-i", input, "-af", `loudnorm=I=${I}:TP=${TP}:LRA=${LRA}:print_format=json`, "-f", "null", "-"], { signal: opts.signal });
  const m = pass1.stderr.match(/\{[\s\S]*?\}/g);
  let measured: LoudnessMeasure | null = null;
  if (m) {
    try {
      measured = JSON.parse(m[m.length - 1]) as LoudnessMeasure;
    } catch {
      measured = null;
    }
  }
  const valid = measured && Number.isFinite(Number(measured.input_i)) && Number(measured.input_i) > -70;
  const filter = valid
    ? `loudnorm=I=${I}:TP=${TP}:LRA=${LRA}:measured_I=${measured!.input_i}:measured_TP=${measured!.input_tp}:measured_LRA=${measured!.input_lra}:measured_thresh=${measured!.input_thresh}:offset=${measured!.target_offset}:linear=true`
    : `loudnorm=I=${I}:TP=${TP}:LRA=${LRA}`;
  await run(FFMPEG, ["-y", "-v", "error", "-i", input, "-af", filter, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", output], { signal: opts.signal });
  return { measured, applied: valid ? "two-pass" : "single-pass" };
}

export async function volumeStats(file: string): Promise<{ meanDb: number | null; maxDb: number | null }> {
  const { stderr } = await run(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-af", "volumedetect", "-vn", "-f", "null", "-"]);
  const mean = stderr.match(/mean_volume:\s*(-?[\d.]+|-inf) dB/);
  const max = stderr.match(/max_volume:\s*(-?[\d.]+|-inf) dB/);
  const num = (s?: string) => (s && s !== "-inf" ? Number(s) : null);
  return { meanDb: num(mean?.[1]), maxDb: num(max?.[1]) };
}

export async function waveformPeaks(file: string, buckets = 900): Promise<{ durationMs: number; peaks: number[] }> {
  const durationMs = await mediaDurationMs(file);
  const rate = 8000;
  const totalSamples = Math.max(1, Math.floor((durationMs / 1000) * rate));
  const per = Math.max(1, Math.floor(totalSamples / buckets));
  const peaks = new Array<number>(buckets).fill(0);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(/*turbopackIgnore: true*/ FFMPEG, ["-v", "error", "-i", file, "-ac", "1", "-ar", String(rate), "-f", "f32le", "-"], { stdio: ["ignore", "pipe", "pipe"] });
    let sample = 0;
    let carry = Buffer.alloc(0);
    child.stdout.on("data", (chunk: Buffer) => {
      const buf = Buffer.concat([carry, chunk]);
      const usable = buf.length - (buf.length % 4);
      for (let o = 0; o < usable; o += 4) {
        const v = Math.abs(buf.readFloatLE(o));
        const b = Math.min(buckets - 1, Math.floor(sample / per));
        if (v > peaks[b]) peaks[b] = v;
        sample++;
      }
      carry = buf.subarray(usable);
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`waveform extraction failed (${code})`))));
  });
  const max = Math.max(0.0001, ...peaks);
  return { durationMs, peaks: peaks.map((p) => Number((p / max).toFixed(3))) };
}

/** Quiet synthetic ambient bed for DEMO mode; no third-party music is ever generated or fetched. */
export async function synthAmbientBed(output: string, seconds: number, signal?: AbortSignal) {
  const t = Math.ceil(seconds + 2).toString();
  const expr = [
    `sine=frequency=110:duration=${t}`,
    `sine=frequency=164.81:duration=${t}`,
    `sine=frequency=220:duration=${t}`,
    `sine=frequency=277.18:duration=${t}`,
  ];
  const inputs = expr.flatMap((e) => ["-f", "lavfi", "-i", e]);
  await run(
    FFMPEG,
    [
      "-y", "-v", "error", ...inputs,
      "-filter_complex",
      "[0][1][2][3]amix=inputs=4:normalize=0,tremolo=f=0.18:d=0.35,lowpass=f=900,volume=0.5[a]",
      "-map", "[a]", "-ar", "44100", "-ac", "2", output,
    ],
    { signal },
  );
}

/** Leading and trailing silence, used to bound approximate caption timing for user-supplied audio. */
export async function speechBounds(file: string, durationMs: number): Promise<{ startMs: number; endMs: number }> {
  const { stderr } = await run(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-af", "silencedetect=noise=-38dB:d=0.3", "-f", "null", "-"]);
  const starts = [...stderr.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) => Number(m[1]) * 1000);
  const ends = [...stderr.matchAll(/silence_end:\s*(-?[\d.]+)/g)].map((m) => Number(m[1]) * 1000);
  let startMs = 0;
  let endMs = durationMs;
  if (starts.length && starts[0] <= 80 && ends.length) startMs = Math.max(0, ends[0] - 80);
  const lastStart = starts[starts.length - 1];
  if (lastStart !== undefined && (ends.length < starts.length || Math.abs(ends[ends.length - 1] - durationMs) < 120) && lastStart > startMs + 500) {
    endMs = Math.min(durationMs, lastStart + 120);
  }
  return { startMs: Math.round(startMs), endMs: Math.round(endMs) };
}
