export type PriceUnit = "image" | "megapixel" | "usage";

export interface ImageModelPreset {
  id: string;
  label: string;
  tier: "cheap" | "balanced" | "premium";
  unit: PriceUnit;
  /** USD per image or per megapixel, from fal's pricing API on 17 Oct 2026. Refreshed live when a key is set. */
  price: number | null;
  /** Used for "usage" billed models, where fal does not publish a flat price. An assumption, labelled as such. */
  assumedPerImageUsd?: number;
  note: string;
  /** Shown first in the wizard; the rest sit behind "Show all models". */
  featured?: boolean;
}

export const IMAGE_MODEL_PRESETS: ImageModelPreset[] = [
  { id: "recraft/v4.1/flash/text-to-image", label: "Recraft V4.1 Flash", tier: "cheap", unit: "image", price: 0.007, note: "Best value for illustration. Strong pen-and-ink and engraving detail, calm empty space for captions. Fixed 768×1344 output; no seed or negative prompt." , featured: true },
  { id: "bytedance/seedream/v5/flash/text-to-image", label: "Seedream V5 Flash", tier: "balanced", unit: "image", price: 0.027, note: "Richest, most cinematic detail. 1024×1792 output. Heavier, darker look." , featured: true },
  { id: "fal-ai/recraft/v4.1/text-to-image", label: "Recraft V4.1", tier: "balanced", unit: "image", price: 0.035, note: "The cleanest pen-and-ink look and best engraving fidelity. 768×1344 output." , featured: true },
  { id: "bytedance/seedream/v5/lite/text-to-image", label: "Seedream V5 Lite", tier: "balanced", unit: "image", price: 0.035, note: "Similar to Flash with better prompt following." },
  { id: "openai/gpt-image-2.5/flare/text-to-image", label: "GPT Image 2.5 Flare (medium quality)", tier: "balanced", unit: "usage", price: null, assumedPerImageUsd: 0.016, note: "Follows directions well; in tests a soft, sepia, painterly look, less crisp than Recraft for engraving. fal's table: $0.0104 at 1024×1536 medium, so about $0.016 at our 1152×2048. Frameflow pins medium quality (fal's default, high, costs about 4× more)." , featured: true },
  { id: "openai/gpt-image-2.5/sunburst/text-to-image", label: "GPT Image 2.5 Sunburst (medium quality)", tier: "balanced", unit: "usage", price: null, assumedPerImageUsd: 0.016, note: "Same price as Flare, a little slower, aimed at extra fidelity on intricate detail." },
  { id: "openai/gpt-image-2", label: "GPT Image 2 (medium quality)", tier: "balanced", unit: "usage", price: null, assumedPerImageUsd: 0.07, note: "The previous generation. About 4× the cost of 2.5 at medium quality; prefer GPT Image 2.5." },
  { id: "krea/v3/text-to-image", label: "Krea V3", tier: "balanced", unit: "megapixel", price: 0.025, note: "Painterly, softer, less true to engraving in tests." },
  { id: "fal-ai/nano-banana-2", label: "Nano Banana 2", tier: "premium", unit: "image", price: 0.08, note: "Strong consistency and up to 14 reference images. Costs about 11× Recraft Flash." },
  { id: "fal-ai/flux/dev", label: "FLUX.1 dev", tier: "balanced", unit: "megapixel", price: 0.025, note: "Bold, flat, graphic look. The previous default." },
  { id: "fal-ai/flux/schnell", label: "FLUX.1 schnell", tier: "cheap", unit: "megapixel", price: 0.003, note: "Cheapest FLUX. Simpler detail." },
];

/** Price of one illustration at the given pixel size. */
export function perImageUsd(p: Pick<ImageModelPreset, "unit" | "price" | "assumedPerImageUsd">, megapixels: number, livePrice?: number | null): number {
  const price = livePrice ?? p.price;
  if (p.unit === "usage") return p.assumedPerImageUsd ?? 0;
  if (price == null) return 0;
  return Number((p.unit === "image" ? price : price * megapixels).toFixed(4));
}

/** Pixels Frameflow asks a live image model for (both orientations). */
export const LIVE_GENERATION_MP = (1152 * 2048) / 1e6;

/** The model a project uses: its own choice, else the default from Settings. */
export function imageModelFor(project: { options: { imageModel?: string } }, settings: { models: { image: string } }): string {
  return project.options.imageModel?.trim() || settings.models.image;
}

/** Cost of one illustration with a model. Unknown (custom) models fall back to the price set in Settings. */
export function imageCostPerImageUsd(modelId: string, fallbackUsd: number, megapixels = LIVE_GENERATION_MP): number {
  const preset = IMAGE_MODEL_PRESETS.find((m) => m.id === modelId);
  return preset ? perImageUsd(preset, megapixels) : fallbackUsd;
}

/** Scenes a video of this length usually has, before a storyboard exists (about one per 5 to 7 seconds). */
export function approxSceneCount(targetSeconds: number): number {
  return Math.max(3, Math.round(targetSeconds / 6.3));
}
