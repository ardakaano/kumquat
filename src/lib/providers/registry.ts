import { imageCostPerImageUsd } from "@/shared/image-models";
import type { AppSettings } from "@/shared/types";
import { AnthropicScriptProvider } from "./anthropic";
import { DemoImageProvider } from "./demo/image";
import { LocalScriptProvider } from "./demo/script";
import { DemoVoiceProvider } from "./demo/voice";
import { ElevenLabsTranscriptionProvider, ElevenLabsVoiceProvider } from "./elevenlabs";
import { FalImageProvider } from "./falai";
import { keyPresent, ProviderError, type ImageProvider, type ScriptProvider, type TranscriptionProvider, type VoiceProvider } from "./types";

/**
 * Providers are resolved here and nowhere else. Demo projects never receive a paid provider;
 * non-demo projects never silently fall back to a demo provider.
 */
export function getScriptProvider(args: { demo: boolean; settings: AppSettings; requireReal?: boolean }): ScriptProvider {
  if (args.demo || !keyPresent("ANTHROPIC_API_KEY")) {
    if (!args.demo && args.requireReal) {
      throw new ProviderError("ANTHROPIC_API_KEY is not set. Add it to .env, or use Script to Video with a prepared script.", "anthropic", "auth");
    }
    return new LocalScriptProvider();
  }
  return new AnthropicScriptProvider({ model: args.settings.models.script });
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
