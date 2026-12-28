import { z } from "zod";
import { CustomProviderSchema, DEFAULT_LOCAL_BASE_URL, DEFAULT_OPENROUTER_MODEL, SCRIPT_PROVIDERS } from "./llm-models";

export const LANGUAGES = ["tr", "en"] as const;
export const INPUT_MODES = ["topic", "script", "document", "url", "audio"] as const;
export const FORMATS = ["9:16", "16:9"] as const;
export const STYLE_IDS = [
  "sketchy-halftone",
  "risograph-editorial",
  "vintage-engraving",
  "minimal-illustrated",
] as const;
export const CAPTION_STYLES = ["auto", "phrase", "word", "classic", "off"] as const;
export const CAPTION_FONTS = ["inter", "montserrat", "playfair", "lora", "bebas", "courier", "caveat"] as const;
export const TEXT_CASES = ["as-written", "upper", "lower", "title"] as const;
export const CAPTION_SIZES = ["s", "m", "l", "xl"] as const;
export const TRANSITIONS = ["cut", "crossfade", "slide", "wipe", "dip"] as const;
export const MOTIONS = [
  "zoom-in",
  "zoom-out",
  "pan-left",
  "pan-right",
  "pan-up",
  "pan-down",
  "drift",
] as const;

export const PROJECT_STATUSES = [
  "draft",
  "script_ready",
  "awaiting_script_approval",
  "storyboard_ready",
  "awaiting_generation_approval",
  "generating_audio",
  "generating_visuals",
  "assembling",
  "rendering",
  "validating",
  "complete",
  "failed",
  "cancelled",
  "paused",
] as const;

export const STEP_NAMES = ["script", "storyboard", "audio", "visuals", "render"] as const;
export const STEP_STATUSES = ["pending", "ready", "running", "stale", "failed"] as const;

export type Language = (typeof LANGUAGES)[number];
export type InputMode = (typeof INPUT_MODES)[number];
export type Format = (typeof FORMATS)[number];
/** The four styles that ship with Kumquat. */
export type BuiltinStyleId = (typeof STYLE_IDS)[number];
/** A built-in style id or the id of a style the user added to the library. */
export type StyleId = string;
export const StyleIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{1,47}$/, "Style ids use lowercase letters, digits and dashes.");
export type CaptionStyle = (typeof CAPTION_STYLES)[number];
export type CaptionFont = (typeof CAPTION_FONTS)[number];
export type TextCase = (typeof TEXT_CASES)[number];
export type CaptionSize = (typeof CAPTION_SIZES)[number];
export type Transition = (typeof TRANSITIONS)[number];
export type Motion = (typeof MOTIONS)[number];
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type StepName = (typeof STEP_NAMES)[number];
export type StepStatus = (typeof STEP_STATUSES)[number];
export type StepMap = Record<StepName, StepStatus>;

export const WordTimingSchema = z.object({
  text: z.string(),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  approx: z.boolean().optional(),
});
export type WordTiming = z.infer<typeof WordTimingSchema>;

export const StyleBibleSchema = z.object({
  presetId: StyleIdSchema,
  palette: z.array(z.string()).max(8).optional(),
  characterNotes: z.string().max(1200).default(""),
  extraPrompt: z.string().max(800).default(""),
  referenceAssetIds: z.array(z.string()).max(6).default([]),
  seedBase: z.number().int().default(1),
});
export type StyleBible = z.infer<typeof StyleBibleSchema>;

const HexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "use a hex colour such as #1C1B20");

/**
 * The project's own caption look. Every field is optional: what is left out comes from the visual style.
 * An empty object means "exactly as the style designs it".
 */
export const CaptionLookSchema = z.object({
  font: z.enum(CAPTION_FONTS).optional(),
  textCase: z.enum(TEXT_CASES).optional(),
  weight: z.number().int().min(300).max(900).optional(),
  color: HexColor.optional(),
  highlight: HexColor.optional(),
  background: z.enum(["box", "none"]).optional(),
  plate: HexColor.optional(),
  plateOpacity: z.number().min(0).max(1).optional(),
  effect: z.enum(["none", "shadow", "outline"]).optional(),
  outlineColor: HexColor.optional(),
  size: z.enum(CAPTION_SIZES).optional(),
  position: z.enum(["lower-third", "center-low"]).optional(),
});
export type CaptionLook = z.infer<typeof CaptionLookSchema>;

export const ProjectOptionsSchema = z.object({
  voiceId: z.string().default(""),
  voiceLabel: z.string().default(""),
  voiceModel: z.string().default(""),
  captionStyle: z.enum(CAPTION_STYLES).default("auto"),
  music: z
    .object({ enabled: z.boolean().default(false), assetId: z.string().nullable().default(null) })
    .default({ enabled: false, assetId: null }),
  hookTitle: z.boolean().default(false),
  styleBible: StyleBibleSchema,
  maxSpendCents: z.number().int().nonnegative().nullable().default(null),
  animatedScenes: z.number().int().min(0).max(12).default(0),
  transcription: z.enum(["manual", "provider"]).default("manual"),
  /** Set only by an explicit user action: language and voice are never assumed. */
  languageConfirmed: z.boolean().default(false),
  voiceConfirmed: z.boolean().default(false),
  /** Illustration model for this project. Empty means the default from Settings. */
  imageModel: z.string().max(200).default(""),
  captionLook: CaptionLookSchema.default({}),
});
export type ProjectOptions = z.infer<typeof ProjectOptionsSchema>;

/**
 * A partial update of the options. Zod 4 applies defaults inside optional fields, so `ProjectOptionsSchema.partial()`
 * would silently reset every field that was not sent (voice, confirmations, music, ...). This schema never invents values.
 */
export const ProjectOptionsPatchSchema = z.object({
  voiceId: z.string().optional(),
  voiceLabel: z.string().optional(),
  voiceModel: z.string().optional(),
  captionStyle: z.enum(CAPTION_STYLES).optional(),
  music: z.object({ enabled: z.boolean().optional(), assetId: z.string().nullable().optional() }).optional(),
  hookTitle: z.boolean().optional(),
  styleBible: StyleBibleSchema.optional(),
  maxSpendCents: z.number().int().nonnegative().nullable().optional(),
  animatedScenes: z.number().int().min(0).max(12).optional(),
  transcription: z.enum(["manual", "provider"]).optional(),
  languageConfirmed: z.boolean().optional(),
  voiceConfirmed: z.boolean().optional(),
  imageModel: z.string().max(200).optional(),
  /** Replaces the whole caption look; send {} to go back to the style's design. */
  captionLook: CaptionLookSchema.optional(),
});
export type ProjectOptionsPatch = z.infer<typeof ProjectOptionsPatchSchema>;

export const ClaimSchema = z.object({
  id: z.string(),
  text: z.string(),
  sourceUrl: z.string().url().nullable(),
  sourceTitle: z.string().nullable().default(null),
  verified: z.boolean(),
  approved: z.boolean().default(false),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const ProjectSourceSchema = z.object({
  topic: z.string().optional(),
  angle: z.string().optional(),
  audience: z.string().optional(),
  thesis: z.string().optional(),
  references: z.array(z.string()).optional(),
  research: z.boolean().optional(),
  url: z.string().optional(),
  urlTitle: z.string().optional(),
  urlSummary: z.string().optional(),
  documentName: z.string().optional(),
  documentKind: z.string().optional(),
  extractedText: z.string().optional(),
  extractedWordCount: z.number().optional(),
  warnings: z.array(z.string()).optional(),
  audioAssetId: z.string().optional(),
  audioFileName: z.string().optional(),
  transcriptText: z.string().optional(),
  draftOrigin: z
    .enum(["pasted", "claude", "openrouter", "local", "custom", "extractive", "demo", "transcript", "manual"])
    .optional(),
  claims: z.array(ClaimSchema).optional(),
});
export type ProjectSource = z.infer<typeof ProjectSourceSchema>;

export const AudioInfoSchema = z.object({
  assetId: z.string(),
  normalizedAssetId: z.string().nullable().default(null),
  waveformAssetId: z.string().nullable().default(null),
  durationMs: z.number().positive(),
  provider: z.string(),
  model: z.string().default(""),
  voiceId: z.string().default(""),
  scriptHash: z.string(),
  words: z.array(WordTimingSchema),
  approximateTiming: z.boolean().default(false),
  timingSource: z.enum(["provider-alignment", "scene-measured", "transcript", "estimated", "manual"]),
  userSupplied: z.boolean().default(false),
});
export type AudioInfo = z.infer<typeof AudioInfoSchema>;

export interface CostLine {
  id: string;
  label: string;
  units: number;
  unit: string;
  unitPriceUsd: number;
  totalUsd: number;
  basis: "estimated" | "measured-units";
}

export interface CostSummary {
  lines: CostLine[];
  totalUsd: number;
  currency: "USD";
  note: string;
}

export interface ProjectCosts {
  estimate?: CostSummary;
  actual?: CostSummary;
}

export interface ValidationCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface ValidationReport {
  ok: boolean;
  checks: ValidationCheck[];
  ranAt: number;
}

export interface RenderInfo {
  videoAssetId: string;
  srtAssetId: string | null;
  manifestAssetId: string | null;
  narrationAssetId: string | null;
  hash: string;
  renderedAt: number;
  durationMs: number;
  width: number;
  height: number;
  fps: number;
  sizeBytes: number;
  validation: ValidationReport;
}

export interface Project {
  id: string;
  title: string;
  mode: InputMode;
  status: ProjectStatus;
  language: Language;
  style: StyleId;
  format: Format;
  targetSeconds: number;
  demo: boolean;
  keepScript: boolean;
  scriptOriginal: string;
  scriptText: string;
  options: ProjectOptions;
  source: ProjectSource;
  steps: StepMap;
  audio: AudioInfo | null;
  render: RenderInfo | null;
  costs: ProjectCosts;
  error: string | null;
  thumbnailAssetId: string | null;
  finalDurationMs: number | null;
  batchId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export type ImageStatus = "empty" | "stale" | "generating" | "ready" | "failed";

export interface Scene {
  id: string;
  projectId: string;
  idx: number;
  text: string;
  durationMs: number;
  startMs: number;
  visualPrompt: string;
  transition: Transition;
  motion: Motion;
  styleOverride: StyleId | null;
  imageAssetId: string | null;
  imageStatus: ImageStatus;
  imageHash: string | null;
  imageSource: "generated" | "uploaded" | "demo" | null;
  animate: boolean;
  seedBump: number;
  notes: string;
  error: string | null;
  updatedAt: number;
}

export type AssetKind =
  | "image"
  | "audio"
  | "audio-normalized"
  | "waveform"
  | "music"
  | "video"
  | "srt"
  | "manifest"
  | "zip"
  | "document"
  | "reference"
  | "transcript"
  | "thumbnail"
  | "log";

export interface Asset {
  id: string;
  projectId: string;
  kind: AssetKind;
  relPath: string;
  mime: string;
  bytes: number;
  meta: Record<string, unknown>;
  createdAt: number;
}

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export type JobType = "produce" | "regenerate_scene" | "render_only";

export interface Job {
  id: string;
  projectId: string;
  type: JobType;
  status: JobStatus;
  step: string | null;
  progress: number;
  message: string | null;
  payload: Record<string, unknown>;
  error: string | null;
  attempts: number;
  cancelRequested: boolean;
  spentCents: number;
  maxSpendCents: number | null;
  batchId: string | null;
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface JobStep {
  id: string;
  jobId: string;
  name: string;
  status: "pending" | "running" | "done" | "failed" | "skipped";
  attempts: number;
  detail: string | null;
  error: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface LogEntry {
  id: number;
  jobId: string;
  ts: number;
  level: "info" | "warn" | "error";
  message: string;
}

export const AppSettingsSchema = z.object({
  models: z.object({
    scriptProvider: z.enum(SCRIPT_PROVIDERS).default("anthropic"),
    script: z.string().default("claude-sonnet-5-5"),
    openRouterModel: z.string().default(DEFAULT_OPENROUTER_MODEL),
    /** A local OpenAI-compatible server (Ollama, LM Studio, llama.cpp, vLLM). Costs $0 per token. */
    localModel: z
      .object({
        baseUrl: z.string().trim().max(300).default(DEFAULT_LOCAL_BASE_URL),
        model: z.string().trim().max(200).default(""),
      })
      .default({ baseUrl: DEFAULT_LOCAL_BASE_URL, model: "" }),
    /** User-added OpenAI-compatible providers ("Other providers"). */
    customProviders: z.array(CustomProviderSchema).max(20).default([]),
    /** Which custom provider is selected as the writing provider. */
    customProviderId: z.string().max(40).default(""),
    image: z.string().default("recraft/v4.1/flash/text-to-image"),
    imageToVideo: z.string().default("fal-ai/kling-video/v2.1/standard/image-to-video"),
    voice: z.string().default("eleven_v4"),
    transcription: z.string().default("scribe_v2"),
  }),
  voiceModels: z
    .record(
      z.string(),
      z.object({
        supportsTags: z.boolean(),
        supportsAlignment: z.boolean(),
        maxChars: z.number().int().positive().optional(),
        note: z.string().default(""),
      }),
    )
    .default({}),
  voice: z.object({
    defaultVoiceId: z.object({ tr: z.string().default(""), en: z.string().default("") }),
    stability: z.number().min(0).max(1).default(0.5),
    similarity: z.number().min(0).max(1).default(0.75),
  }),
  prices: z.object({
    claudeInputPerMTokUsd: z.number().default(3),
    claudeOutputPerMTokUsd: z.number().default(15),
    openRouterInputPerMTokUsd: z.number().default(0.02),
    openRouterOutputPerMTokUsd: z.number().default(0.1),
    imageUsd: z.number().default(0.007),
    imageToVideoPerSecondUsd: z.number().default(0.07),
    voicePer1kCharsUsd: z.number().default(0.2),
    transcriptionPerMinuteUsd: z.number().default(0.4),
  }),
  limits: z.object({
    maxSpendPerVideoUsd: z.number().default(3),
    maxBatchSpendUsd: z.number().default(25),
    maxParallelJobs: z.number().int().min(1).max(4).default(1),
    imageConcurrency: z.number().int().min(1).max(6).default(3),
    maxAnimatedScenes: z.number().int().min(0).max(12).default(0),
  }),
  output: z.object({
    fps: z.number().int().default(30),
    crf: z.number().int().min(12).max(30).default(23),
    renderConcurrency: z.number().int().min(0).max(16).default(0),
    musicDuckLevel: z.number().min(0).max(1).default(0.14),
    grain: z.number().min(0).max(1).default(0.2),
  }),
  speaking: z.object({
    wpmTr: z.number().default(135),
    wpmEn: z.number().default(150),
  }),
  defaults: z.object({
    language: z.enum(LANGUAGES).default("en"),
    style: StyleIdSchema.default("sketchy-halftone"),
    format: z.enum(FORMATS).default("9:16"),
    targetSeconds: z.number().default(45),
    captionStyle: z.enum(CAPTION_STYLES).default("auto"),
  }),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const DEFAULT_SETTINGS: AppSettings = AppSettingsSchema.parse({
  models: {},
  voiceModels: {
    eleven_v4: {
      supportsTags: true,
      supportsAlignment: false,
      maxChars: 10000,
      note: "Flagship model (90+ languages). Audio tags such as [whispers] are performance direction, not spoken words. Alignment is off until you confirm the Text-to-Speech timestamps endpoint accepts this model on your plan; with it off, each scene is synthesised separately so scene timing is measured.",
    },
    eleven_v4_turbo: {
      supportsTags: true,
      supportsAlignment: false,
      maxChars: 10000,
      note: "Real-time variant of v4. Built for low latency rather than long-form narration.",
    },
    eleven_v3: {
      supportsTags: true,
      supportsAlignment: false,
      maxChars: 5000,
      note: "Previous expressive model. Audio tags are interpreted. 5,000 character limit per request.",
    },
    eleven_multilingual_v2: {
      supportsTags: false,
      supportsAlignment: true,
      maxChars: 10000,
      note: "Audio tags are not interpreted and would be read aloud, so they are stripped before synthesis. Most stable on long narration.",
    },
    eleven_flash_v2_5: {
      supportsTags: false,
      supportsAlignment: true,
      maxChars: 40000,
      note: "Low-latency, lower-cost model. Audio tags are not supported.",
    },
  },
  voice: { defaultVoiceId: {} },
  prices: {},
  limits: {},
  output: {},
  speaking: {},
  defaults: {},
});
