import type { AppSettings } from "./types";

/** Writing (LLM) providers Kumquat can use for scripts, storyboards, research, rewrites and styles. */
export const SCRIPT_PROVIDERS = ["anthropic", "openrouter"] as const;
export type ScriptProviderId = (typeof SCRIPT_PROVIDERS)[number];

export const SCRIPT_PROVIDER_LABELS: Record<ScriptProviderId, string> = {
  anthropic: "Anthropic",
  openrouter: "OpenRouter",
};

export const SCRIPT_KEY_NAMES = {
  anthropic: "ANTHROPIC_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
} as const satisfies Record<ScriptProviderId, string>;
export type ScriptKeyName = (typeof SCRIPT_KEY_NAMES)[ScriptProviderId];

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
  keyName: ScriptKeyName;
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
  };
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
