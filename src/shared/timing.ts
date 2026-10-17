import { wordTokens } from "./script";
import type { WordTiming } from "./types";

export const MIN_SCENE_MS = 800;

export interface SceneSpan {
  startMs: number;
  endMs: number;
}

/**
 * Scene boundaries follow the narration: each cut lands in the pause between the last word of one
 * scene and the first word of the next. Returns null if the word counts do not line up.
 */
export function reconcileScenes(
  sceneTexts: string[],
  words: WordTiming[],
  audioMs: number,
): SceneSpan[] | null {
  const counts = sceneTexts.map((t) => wordTokens(t).length);
  const total = counts.reduce((a, b) => a + b, 0);
  if (!sceneTexts.length || total !== words.length) return null;

  const bounds: number[] = [0];
  let idx = 0;
  for (let i = 0; i < sceneTexts.length - 1; i++) {
    idx += counts[i];
    if (idx <= 0 || idx >= words.length) {
      bounds.push(bounds[bounds.length - 1]);
      continue;
    }
    bounds.push(Math.round((words[idx - 1].endMs + words[idx].startMs) / 2));
  }
  bounds.push(Math.round(audioMs));

  for (let i = 1; i < bounds.length; i++) {
    bounds[i] = Math.max(bounds[i], bounds[i - 1] + 200);
  }
  const scale = bounds[bounds.length - 1] > audioMs ? audioMs / bounds[bounds.length - 1] : 1;
  const fixed = scale < 1 ? bounds.map((b) => Math.round(b * scale)) : bounds;
  fixed[fixed.length - 1] = Math.round(audioMs);
  return sceneTexts.map((_, i) => ({ startMs: fixed[i], endMs: fixed[i + 1] }));
}

export function layoutDurations(durations: number[]): SceneSpan[] {
  let cursor = 0;
  return durations.map((d) => {
    const span = { startMs: cursor, endMs: cursor + d };
    cursor += d;
    return span;
  });
}

/**
 * Change one scene's duration while the total stays fixed to the narration length. The neighbour
 * (next scene, or previous for the last scene) absorbs the difference and never drops below the minimum.
 */
export function adjustSceneDuration(
  durations: number[],
  index: number,
  requestedMs: number,
  minMs = MIN_SCENE_MS,
): number[] {
  if (durations.length < 2 || index < 0 || index >= durations.length) return durations.slice();
  const neighbour = index < durations.length - 1 ? index + 1 : index - 1;
  const pair = durations[index] + durations[neighbour];
  const next = Math.round(Math.min(Math.max(requestedMs, minMs), pair - minMs));
  const out = durations.slice();
  out[index] = next;
  out[neighbour] = pair - next;
  return out;
}

export function wordCountForScenes(sceneTexts: string[]): number[] {
  return sceneTexts.map((t) => wordTokens(t).length);
}

export function nudgeWord(
  words: WordTiming[],
  index: number,
  patch: { startMs?: number; endMs?: number },
  audioMs: number,
): WordTiming[] {
  if (index < 0 || index >= words.length) return words;
  const out = words.map((w) => ({ ...w }));
  const prevEnd = index > 0 ? out[index - 1].startMs + 40 : 0;
  const nextStart = index < out.length - 1 ? out[index + 1].endMs - 40 : audioMs;
  const w = out[index];
  const start = Math.round(Math.min(Math.max(patch.startMs ?? w.startMs, prevEnd), nextStart - 40));
  const end = Math.round(Math.min(Math.max(patch.endMs ?? w.endMs, start + 40), nextStart));
  w.startMs = start;
  w.endMs = end;
  w.approx = false;
  return out;
}
