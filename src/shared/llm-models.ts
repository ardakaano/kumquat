import { z } from "zod";
import type { AppSettings } from "./types";

/** Writing (LLM) providers Kumquat can use for scripts, storyboards, research, rewrites and styles. */
export const SCRIPT_PROVIDERS = ["anthropic", "openrouter", "local", "custom"] as const;
export type ScriptProviderId = (typeof SCRIPT_PROVIDERS)[number];

export const SCRIPT_PROVIDER_LABELS: Record<ScriptProviderId, string> = {
  anthropic: "Anthropic",
  openrouter: "OpenRouter",
  local: "Local model",
  custom: "Other provider",
};

export const SCRIPT_KEY_NAMES = {
  anthropic: "ANTHROPIC_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
} as const;

/** Optional bearer token for an OpenAI-compatible local server (Ollama, LM Studio, llama.cpp, vLLM). */
export const LOCAL_KEY_ENV = "KUMQUAT_LOCAL_API_KEY";
export const DEFAULT_LOCAL_BASE_URL = "http://127.0.0.1:11434/v1";

/** Env var that holds a custom ("other provider") key, derived from its slug: `groq` -> KUMQUAT_PROVIDER_GROQ_API_KEY. */
export function customProviderKeyName(id: string): string {
  return `KUMQUAT_PROVIDER_${id.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_API_KEY`;
}

/** True for env var names Kumquat manages for local and custom writing providers. */
export function isProviderKeyEnvName(name: string): boolean {
  return name === LOCAL_KEY_ENV || /^KUMQUAT_PROVIDER_[A-Z0-9_]+_API_KEY$/.test(name);
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** An "Other providers" entry: any OpenAI-compatible endpoint the user adds (Groq, Together, Mistral, xAI, own server…). */
export const CustomProviderSchema = z.object({
  id: z.string().min(1).max(24).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, digits and hyphens (for example groq or my-server)."),
  name: z.string().trim().min(1, "Give the provider a name.").max(40),
  baseUrl: z.string().trim().max(300).refine(isHttpUrl, "Enter a full http:// or https:// base URL."),
  model: z.string().trim().max(200).default(""),
  /** USD per 1M input tokens; used for cost estimates only. */
  inputPerMTokUsd: z.number().min(0).max(1000).default(0),
  /** USD per 1M output tokens; used for cost estimates only. */
  outputPerMTokUsd: z.number().min(0).max(1000).default(0),
});
export type CustomProvider = z.infer<typeof CustomProviderSchema>;

export function slugifyProviderId(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return base || "provider";
}

/** The "Other providers" entry currently selected in Settings (or the first one). */
export function activeCustomProvider(settings: Pick<AppSettings, "models">): CustomProvider | undefined {
  const list = settings.models.customProviders;
  return list.find((p) => p.id === settings.models.customProviderId) ?? list[0];
}

export type OpenRouterVendor = "deepseek" | "minimax" | "other";
export type ModelTier = "cheap" | "balanced" | "premium";

export interface OpenRouterModelPreset {
  id: string;
  label: string;
  vendor: Exclude<OpenRouterVendor, "other">;
  tier: ModelTier;
  /** USD per 1M input tokens, from OpenRouter's public model list on 27 Dec 2026. Prices are editable in Settings. */
  inputPerMTokUsd: number;
  outputPerMTokUsd: number;
  contextK: number;
  note: string;
}

export const DEFAULT_OPENROUTER_MODEL = "deepseek/deepseek-v4.1-flash-1214";

/** Curated OpenRouter models that work well for structured writing. Any other OpenRouter model ID can be typed in Settings. */
export const OPENROUTER_MODEL_PRESETS: OpenRouterModelPreset[] = [
  {
    id: "deepseek/deepseek-v4.1-flash-1214",
    label: "DeepSeek V4.1 Flash 1214",
    vendor: "deepseek",
    tier: "cheap",
    inputPerMTokUsd: 0.02,
    outputPerMTokUsd: 0.1,
    contextK: 1049,
    note: "Newest DeepSeek flash build: 1M context, image+text input and structured outputs. Extremely cheap; a good default for scripts and storyboards.",
  },
  {
    id: "deepseek/deepseek-v4.1-flash",
    label: "DeepSeek V4.1 Flash",
    vendor: "deepseek",
    tier: "cheap",
    inputPerMTokUsd: 0.05,
    outputPerMTokUsd: 0.24,
    contextK: 1049,
    note: "Stable alias of DeepSeek V4.1 Flash. Slightly more expensive than the dated snapshot on OpenRouter.",
  },
  {
    id: "deepseek/deepseek-v4-pro-0813",
    label: "DeepSeek V4 Pro",
    vendor: "deepseek",
    tier: "premium",
    inputPerMTokUsd: 1.32,
    outputPerMTokUsd: 3.96,
    contextK: 1049,
    note: "DeepSeek's flagship for nuanced editorial writing. About 66× the input price and 40× the output price of the Flash build.",
  },
  {
    id: "deepseek/deepseek-v3.2",
    label: "DeepSeek V3.2",
    vendor: "deepseek",
    tier: "balanced",
    inputPerMTokUsd: 0.26,
    outputPerMTokUsd: 0.38,
    contextK: 164,
    note: "Previous DeepSeek generation. Still capable and reasonably cheap if you prefer it to V4.",
  },
  {
    id: "minimax/minimax-m3.1-flash",
    label: "MiniMax M3.1 Flash",
    vendor: "minimax",
    tier: "cheap",
    inputPerMTokUsd: 0.075,
    outputPerMTokUsd: 0.3,
    contextK: 1049,
    note: "MiniMax's fast model with 1M context and structured outputs. A good low-cost alternative to DeepSeek Flash.",
  },
  {
    id: "minimax/minimax-m3",
    label: "MiniMax M3",
    vendor: "minimax",
    tier: "balanced",
    inputPerMTokUsd: 0.3,
    outputPerMTokUsd: 1.2,
    contextK: 1049,
    note: "Balanced MiniMax model. Pricier than M3.1 Flash without the flagship price of M4.",
  },
  {
    id: "minimax/minimax-m4",
    label: "MiniMax M4",
    vendor: "minimax",
    tier: "premium",
    inputPerMTokUsd: 0.8,
    outputPerMTokUsd: 3.1,
    contextK: 1049,
    note: "MiniMax's flagship (1M context, image/video/text input, structured outputs). Highest MiniMax quality and price.",
  },
];

export function openRouterModelPreset(id: string): OpenRouterModelPreset | undefined {
  return OPENROUTER_MODEL_PRESETS.find((m) => m.id === id);
}

export function openRouterVendor(id: string): OpenRouterVendor {
  const prefix = id.trim().toLowerCase().split("/")[0];
  if (prefix === "deepseek") return "deepseek";
  if (prefix === "minimax") return "minimax";
  return "other";
}

export interface ActiveScriptModel {
  provider: ScriptProviderId;
  providerLabel: string;
  model: string;
  /** Human-friendly model name when known (a preset label), otherwise the model ID. */
  label: string;
  vendor: "anthropic" | Exclude<OpenRouterVendor, "other"> | "other";
  vendorLabel: string;
  inputPerMTokUsd: number;
  outputPerMTokUsd: number;
  /** Env var that holds the provider's API key (optional for local and custom providers). */
  keyName: string;
  /** True when the provider cannot work without its API key (Anthropic, OpenRouter). */
  keyRequired: boolean;
  /** Base URL for local and custom OpenAI-compatible providers. */
  baseUrl: string;
  /** False when a local/custom provider still lacks a base URL or model ID. Always true for Anthropic/OpenRouter. */
  configured: boolean;
}

/** The writing model Settings currently selects, with the prices that apply to it. */
export function activeScriptModel(settings: Pick<AppSettings, "models" | "prices">): ActiveScriptModel {
  if (settings.models.scriptProvider === "openrouter") {
    const model = settings.models.openRouterModel.trim() || DEFAULT_OPENROUTER_MODEL;
    const preset = openRouterModelPreset(model);
    const vendor = openRouterVendor(model);
    return {
      provider: "openrouter",
      providerLabel: SCRIPT_PROVIDER_LABELS.openrouter,
      model,
      label: preset?.label ?? model,
      vendor,
      vendorLabel: vendor === "deepseek" ? "DeepSeek" : vendor === "minimax" ? "MiniMax" : "OpenRouter",
      inputPerMTokUsd: settings.prices.openRouterInputPerMTokUsd,
      outputPerMTokUsd: settings.prices.openRouterOutputPerMTokUsd,
      keyName: SCRIPT_KEY_NAMES.openrouter,
      keyRequired: true,
      baseUrl: "",
      configured: true,
    };
  }
  if (settings.models.scriptProvider === "local") {
    const local = settings.models.localModel;
    const model = local.model.trim();
    const baseUrl = local.baseUrl.trim();
    return {
      provider: "local",
      providerLabel: SCRIPT_PROVIDER_LABELS.local,
      model,
      label: model || "Not configured",
      vendor: "other",
      vendorLabel: "Local",
      inputPerMTokUsd: 0,
      outputPerMTokUsd: 0,
      keyName: LOCAL_KEY_ENV,
      keyRequired: false,
      baseUrl,
      configured: Boolean(model && isHttpUrl(baseUrl)),
    };
  }
  if (settings.models.scriptProvider === "custom") {
    const p = activeCustomProvider(settings);
    const model = p?.model.trim() ?? "";
    const baseUrl = p?.baseUrl.trim() ?? "";
    return {
      provider: "custom",
      providerLabel: p?.name ?? SCRIPT_PROVIDER_LABELS.custom,
      model,
      label: model || "Not configured",
      vendor: "other",
      vendorLabel: p?.name ?? SCRIPT_PROVIDER_LABELS.custom,
      inputPerMTokUsd: p?.inputPerMTokUsd ?? 0,
      outputPerMTokUsd: p?.outputPerMTokUsd ?? 0,
      keyName: p ? customProviderKeyName(p.id) : "",
      keyRequired: false,
      baseUrl,
      configured: Boolean(p && model && isHttpUrl(baseUrl)),
    };
  }
  return {
    provider: "anthropic",
    providerLabel: SCRIPT_PROVIDER_LABELS.anthropic,
    model: settings.models.script,
    label: settings.models.script,
    vendor: "anthropic",
    vendorLabel: "Anthropic",
    inputPerMTokUsd: settings.prices.claudeInputPerMTokUsd,
    outputPerMTokUsd: settings.prices.claudeOutputPerMTokUsd,
    keyName: SCRIPT_KEY_NAMES.anthropic,
    keyRequired: true,
    baseUrl: "",
    configured: true,
  };
}

/** One-line, user-facing reason why the selected writing provider cannot be used yet. */
export function writingProviderHint(m: ActiveScriptModel): string {
  if (m.keyRequired) return `${m.keyName} is not set. Add it in Settings → API keys, or switch the writing provider.`;
  return `${m.providerLabel} is not ready. Set its base URL and model in Settings → Models.`;
}

/** Short label for cost lines and reports: "DeepSeek V4.1 Flash 1214 (OpenRouter)", "qwen2.5:7b (Local model)", "llama-3.3-70b (Groq)". */
export function scriptModelDisplay(m: ActiveScriptModel): string {
  if (m.provider === "anthropic") return m.model;
  return `${m.label} (${m.providerLabel})`;
}

/** Estimated USD cost of one writing call from its token usage, using the active provider's unit prices. */
export function scriptTokenCostUsd(usage: { inputTokens?: number; outputTokens?: number }, settings: Pick<AppSettings, "models" | "prices">): number {
  const m = activeScriptModel(settings);
  return ((usage.inputTokens ?? 0) * m.inputPerMTokUsd + (usage.outputTokens ?? 0) * m.outputPerMTokUsd) / 1e6;
}

/** Estimated USD cost of one writing call from raw token counts. */
export function scriptTokensCostUsd(inputTokens: number, outputTokens: number, settings: Pick<AppSettings, "models" | "prices">): number {
  return scriptTokenCostUsd({ inputTokens, outputTokens }, settings);
}

export function formatPerMTok(usd: number): string {
  if (usd === 0) return "$0";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  if (usd < 0.1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}
