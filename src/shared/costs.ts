import { countWords, spokenText } from "./script";
import { imageHashFor } from "./render";
import { imageCostPerImageUsd, imageModelFor } from "./image-models";
import { activeScriptModel } from "./llm-models";
import type { AppSettings, CostLine, CostSummary, Project, Scene } from "./types";

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

export function sceneNeedsImage(scene: Scene, project: Project, settings: AppSettings): boolean {
  if (["empty", "failed", "stale", "generating"].includes(scene.imageStatus)) return true;
  if (!scene.imageAssetId) return true;
  if (scene.imageSource === "uploaded") return false;
  const wanted = imageHashFor({ scene, project, modelId: imageModelFor(project, settings) });
  return wanted !== scene.imageHash;
}

export function estimateCost(args: {
  project: Project;
  scenes: Scene[];
  settings: AppSettings;
  onlySceneIds?: string[];
  includeAudio?: boolean;
  includeStoryboard?: boolean;
}): CostSummary {
  const { project, scenes, settings } = args;
  const lines: CostLine[] = [];
  const add = (l: Omit<CostLine, "totalUsd" | "basis"> & { basis?: CostLine["basis"] }) =>
    lines.push({ ...l, basis: l.basis ?? "estimated", totalUsd: round(l.units * l.unitPriceUsd) });

  if (project.demo) {
    return {
      lines: [],
      totalUsd: 0,
      currency: "USD",
      note: "DEMO mode: narration is a local system voice and art is generated on this Mac. No paid API calls are made.",
    };
  }

  const p = settings.prices;
  const needsAudio = args.includeAudio !== false && project.mode !== "audio" && !project.audio;
  if (needsAudio) {
    const chars = spokenText(project.scriptText).length;
    add({
      id: "voice",
      label: `Narration · ${settings.models.voice}`,
      units: round(chars / 1000, 2),
      unit: "1k chars",
      unitPriceUsd: p.voicePer1kCharsUsd,
    });
  }
  if (project.mode === "audio" && project.options.transcription === "provider" && !project.audio && project.source.audioFileName) {
    const minutes = Math.max(0.1, project.targetSeconds / 60);
    add({
      id: "transcription",
      label: `Transcription · ${settings.models.transcription}`,
      units: round(minutes, 2),
      unit: "min",
      unitPriceUsd: p.transcriptionPerMinuteUsd,
    });
  }

  const target = args.onlySceneIds ? scenes.filter((s) => args.onlySceneIds!.includes(s.id)) : scenes;
  const imageCount = target.filter((s) => sceneNeedsImage(s, project, settings)).length;
  if (imageCount) {
    add({
      id: "images",
      label: `Illustrations · ${imageModelFor(project, settings)}`,
      units: imageCount,
      unit: "images",
      unitPriceUsd: imageCostPerImageUsd(imageModelFor(project, settings), p.imageUsd),
    });
  }

  const animated = Math.min(project.options.animatedScenes, settings.limits.maxAnimatedScenes);
  if (animated > 0) {
    const avgSec = scenes.length ? scenes.reduce((a, s) => a + s.durationMs, 0) / scenes.length / 1000 : 5;
    add({
      id: "animation",
      label: `Image-to-video · ${settings.models.imageToVideo}`,
      units: round(animated * Math.min(10, Math.max(3, avgSec)), 1),
      unit: "seconds",
      unitPriceUsd: p.imageToVideoPerSecondUsd,
    });
  }

  if (args.includeStoryboard) {
    const words = countWords(project.scriptText);
    const inTok = words * 1.8 + 900;
    const outTok = scenes.length * 110 + 300;
    const script = activeScriptModel(settings);
    add({
      id: "claude",
      label: `Storyboard direction · ${script.provider === "openrouter" ? `${script.label} (OpenRouter)` : settings.models.script}`,
      units: round((inTok + outTok) / 1e6, 4),
      unit: "Mtok",
      unitPriceUsd: round((inTok * script.inputPerMTokUsd + outTok * script.outputPerMTokUsd) / (inTok + outTok), 4),
    });
  }

  const totalUsd = round(lines.reduce((a, l) => a + l.totalUsd, 0), 3);
  return {
    lines,
    totalUsd,
    currency: "USD",
    note: "Estimated from the unit prices in Settings. Provider billing is the source of truth.",
  };
}

export function toCents(usd: number) {
  return Math.ceil(usd * 100 - 1e-9);
}

/** 30% headroom for retries, never below 25 cents, capped by the configured per-video ceiling. */
export function suggestedMaxSpendCents(estimateUsd: number, settings: AppSettings) {
  const ceiling = toCents(settings.limits.maxSpendPerVideoUsd);
  return Math.min(ceiling, Math.max(25, toCents(estimateUsd * 1.3)));
}
