import { imageCostPerImageUsd } from "@/shared/image-models";
import { LOCAL_KEY_ENV, activeCustomProvider, activeScriptModel, customProviderKeyName, writingProviderHint } from "@/shared/llm-models";
import type { AppSettings } from "@/shared/types";
import { AnthropicScriptProvider } from "./anthropic";
import { DemoImageProvider } from "./demo/image";
import { LocalScriptProvider } from "./demo/script";
import { DemoVoiceProvider } from "./demo/voice";
import { ElevenLabsTranscriptionProvider, ElevenLabsVoiceProvider } from "./elevenlabs";
import { FalImageProvider } from "./falai";
import { OpenRouterScriptProvider } from "./openrouter";
import { keyPresent, ProviderError, type ImageProvider, type ScriptProvider, type TranscriptionProvider, type VoiceProvider } from "./types";

/** True when the writing provider selected in Settings is ready to use (key present, or local/custom endpoint configured). */
export function hasScriptKey(settings: AppSettings): boolean {
  const choice = activeScriptModel(settings);
  if (!choice.configured) return false;
  if (choice.keyRequired && !keyPresent(choice.keyName)) return false;
  return true;
}

/** Which optional local/custom provider keys are saved in .env (booleans only; key values never leave the server). */
export function providerKeyStatus(settings: AppSettings) {
  const custom: Record<string, boolean> = {};
  for (const p of settings.models.customProviders) custom[p.id] = keyPresent(customProviderKeyName(p.id));
  return { local: keyPresent(LOCAL_KEY_ENV), custom };
}

/**
 * Providers are resolved here and nowhere else. Demo projects never receive a paid provider;
 * non-demo projects never silently fall back to a demo provider.
 * The writing provider is chosen in Settings: Anthropic directly, OpenRouter (DeepSeek, MiniMax, any OpenRouter model),
 * a local OpenAI-compatible server (Ollama, LM Studio, llama.cpp, vLLM), or another OpenAI-compatible provider.
 */
export function getScriptProvider(args: { demo: boolean; settings: AppSettings; requireReal?: boolean }): ScriptProvider {
  if (args.demo) return new LocalScriptProvider();
  const choice = activeScriptModel(args.settings);
  if (!hasScriptKey(args.settings)) {
    if (args.requireReal) throw new ProviderError(writingProviderHint(choice), choice.provider, "auth");
    return new LocalScriptProvider();
  }
  if (choice.provider === "openrouter") return new OpenRouterScriptProvider({ model: choice.model });
  if (choice.provider === "local") {
    return new OpenRouterScriptProvider({
      model: choice.model,
      baseUrl: choice.baseUrl,
      apiKeyEnv: LOCAL_KEY_ENV,
      keyRequired: false,
      providerId: "local-model",
      providerLabel: choice.providerLabel,
      webSearch: false,
      structuredOutputs: false,
      timeoutMs: 300_000,
    });
  }
  if (choice.provider === "custom") {
    const p = activeCustomProvider(args.settings);
    if (!p) throw new ProviderError(writingProviderHint(choice), "custom", "auth");
    return new OpenRouterScriptProvider({
      model: choice.model,
      baseUrl: choice.baseUrl,
      apiKeyEnv: customProviderKeyName(p.id),
      keyRequired: false,
      providerId: "custom",
      providerLabel: p.name,
      webSearch: false,
      structuredOutputs: false,
      timeoutMs: 180_000,
    });
  }
  return new AnthropicScriptProvider({ model: choice.model });
}

export function getImageProvider(args: { demo: boolean; settings: AppSettings; model?: string }): ImageProvider {
  if (args.demo) return new DemoImageProvider();
  if (!keyPresent("FAL_KEY")) throw new ProviderError("FAL_KEY is not set. Add it to .env or switch this project to DEMO mode.", "fal", "auth");
  return new FalImageProvider({ imageUsd: imageCostPerImageUsd(args.model ?? args.settings.models.image, args.settings.prices.imageUsd), videoPerSecondUsd: args.settings.prices.imageToVideoPerSecondUsd });
}

export function getVoiceProvider(args: { demo: boolean; settings: AppSettings }): VoiceProvider {
  if (args.demo) return new DemoVoiceProvider();
  if (!keyPresent("ELEVENLABS_API_KEY")) throw new ProviderError("ELEVENLABS_API_KEY is not set. Add it to .env or switch this project to DEMO mode.", "elevenlabs", "auth");
  return new ElevenLabsVoiceProvider({ pricePer1kChars: args.settings.prices.voicePer1kCharsUsd });
}

export function getTranscriptionProvider(args: { settings: AppSettings }): TranscriptionProvider | null {
  if (!keyPresent("ELEVENLABS_API_KEY")) return null;
  return new ElevenLabsTranscriptionProvider({ pricePer1kChars: 0, transcriptionPerMinute: args.settings.prices.transcriptionPerMinuteUsd });
}
