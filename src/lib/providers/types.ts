import type { BuiltinStyleId, Claim, Language, Motion, StyleId, WordTiming } from "@/shared/types";
import type { TrendSignalSummary, VideoIdea } from "@/shared/trends";
import { isProviderKeyEnvName } from "@/shared/llm-models";

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly kind: "auth" | "quota" | "rate_limit" | "timeout" | "content_policy" | "bad_request" | "server" | "network" | "unknown" = "unknown",
    public readonly retryable = false,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface Usage {
  inputTokens?: number;
  outputTokens?: number;
}

/* ------------------------------ ScriptProvider ------------------------------ */

export interface SceneDirection {
  index: number;
  visualPrompt: string;
  motion?: string;
  transition?: string;
}

export interface DirectScenesRequest {
  script: string;
  scenes: { index: number; text: string }[];
  language: Language;
  styleId: StyleId;
  title: string;
  characterNotes?: string;
  signal?: AbortSignal;
}

export interface DraftRequest {
  kind: "topic" | "document" | "url";
  language: Language;
  targetWords: number;
  topic?: string;
  angle?: string;
  audience?: string;
  thesis?: string;
  references?: string[];
  sourceText?: string;
  research?: boolean;
  signal?: AbortSignal;
}

export interface DraftResult {
  title: string;
  script: string;
  claims: Claim[];
  summary?: string;
  usage: Usage;
}

export interface RewriteRequest {
  script: string;
  language: Language;
  mode: "polish" | "fit";
  targetWords?: number;
  signal?: AbortSignal;
}

export interface StyleDraftRequest {
  name: string;
  description: string;
  builtIns: { id: string; name: string; tagline: string }[];
  signal?: AbortSignal;
}

export interface StyleDraft {
  name: string;
  tagline: string;
  prompt: string;
  negative: string;
  basedOn: BuiltinStyleId;
  palette: { paper: string; ink: string; accent: string; accent2: string; muted: string };
  caption: { style: "phrase" | "word" | "classic"; uppercase: boolean; color: string; highlight: string; plate: string };
  motion: Motion[];
}

export interface TranslateTextRequest {
  text: string;
  target: Language;
  signal?: AbortSignal;
}

export interface TrendIdeasRequest {
  language: Language;
  signals: TrendSignalSummary;
  count?: number;
  signal?: AbortSignal;
}

export interface ScriptProvider {
  readonly id: string;
  readonly model: string;
  directScenes(req: DirectScenesRequest): Promise<{ directions: SceneDirection[]; usage: Usage }>;
  draft(req: DraftRequest): Promise<DraftResult>;
  rewrite(req: RewriteRequest): Promise<{ script: string; usage: Usage }>;
  /** Paid style drafting from plain words. Implemented by every hosted writing provider. */
  draftStyle?(req: StyleDraftRequest): Promise<{ style: StyleDraft; usage: Usage }>;
  /** Plain-text translation, used when an imported URL is in the other language. */
  translate?(req: TranslateTextRequest): Promise<{ text: string; usage: Usage }>;
  /** Turns a Trend Radar signal summary into concrete short-video ideas. */
  suggestTrendIdeas?(req: TrendIdeasRequest): Promise<{ ideas: VideoIdea[]; usage: Usage }>;
}

/* ------------------------------ ImageProvider ------------------------------ */

export interface ImageRequest {
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  seed: number;
  styleId: StyleId;
  model: string;
  referenceImages?: { path: string; mime: string }[];
  label?: string;
  signal?: AbortSignal;
}

export interface ImageResult {
  bytes: Buffer;
  mime: string;
  ext: "png" | "jpg" | "webp";
  width: number;
  height: number;
  model: string;
  seed: number;
  params: Record<string, unknown>;
  requestId?: string;
  costUsd: number;
  costBasis: "estimated" | "measured-units";
}

export interface AnimateRequest {
  imagePath: string;
  prompt: string;
  seconds: number;
  model: string;
  signal?: AbortSignal;
}

export interface AnimateResult {
  bytes: Buffer;
  mime: string;
  ext: "mp4";
  model: string;
  params: Record<string, unknown>;
  costUsd: number;
  costBasis: "estimated" | "measured-units";
}

export interface ImageProvider {
  readonly id: string;
  generate(req: ImageRequest): Promise<ImageResult>;
  animate?(req: AnimateRequest): Promise<AnimateResult>;
}

/* ------------------------------ VoiceProvider ------------------------------ */

export interface VoiceOption {
  id: string;
  label: string;
  language?: string;
  preview?: string;
}

export interface SynthesizeRequest {
  text: string;
  language: Language;
  voiceId: string;
  model: string;
  signal?: AbortSignal;
  previousText?: string;
  nextText?: string;
  stability?: number;
  similarity?: number;
}

export interface SynthesizeResult {
  bytes: Buffer;
  mime: string;
  ext: "mp3" | "wav";
  words: WordTiming[] | null;
  characters: number;
  costUsd: number;
  costBasis: "estimated" | "measured-units";
  requestId?: string;
}

export interface VoiceProvider {
  readonly id: string;
  listVoices(language?: Language): Promise<VoiceOption[]>;
  synthesize(req: SynthesizeRequest, opts: { withAlignment: boolean }): Promise<SynthesizeResult>;
}

/* ------------------------- TranscriptionProvider ------------------------- */

export interface TranscribeRequest {
  audioPath: string;
  language: Language;
  model: string;
  signal?: AbortSignal;
}

export interface TranscribeResult {
  text: string;
  words: WordTiming[];
  costUsd: number;
  costBasis: "estimated" | "measured-units";
}

export interface TranscriptionProvider {
  readonly id: string;
  transcribe(req: TranscribeRequest): Promise<TranscribeResult>;
}

export type KeyName = "ANTHROPIC_API_KEY" | "OPENROUTER_API_KEY" | "FAL_KEY" | "ELEVENLABS_API_KEY" | "TREG_TOKEN";

export function keyPresent(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

export function keyStatus() {
  return {
    anthropic: keyPresent("ANTHROPIC_API_KEY"),
    openrouter: keyPresent("OPENROUTER_API_KEY"),
    fal: keyPresent("FAL_KEY"),
    elevenlabs: keyPresent("ELEVENLABS_API_KEY"),
    treg: keyPresent("TREG_TOKEN"),
  };
}

/** Redacts anything resembling a credential from log/error text. */
export function redact(text: string): string {
  let out = text;
  for (const name of ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "FAL_KEY", "ELEVENLABS_API_KEY", "TREG_TOKEN", ...Object.keys(process.env).filter(isProviderKeyEnvName)]) {
    const v = process.env[name];
    if (v && v.length > 6) out = out.split(v).join("[redacted]");
  }
  return out
    .replace(/sk-ant-[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/sk-or-v1-[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/sk-or-[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/(xi-api-key|authorization|x-api-key)["']?\s*[:=]\s*["']?[^\s"',}]+/gi, "$1: [redacted]")
    .replace(/Key\s+[A-Za-z0-9:_-]{16,}/g, "Key [redacted]");
}
