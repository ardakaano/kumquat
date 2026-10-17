# Image model comparison

Run on 17 Oct 2026 through fal, with the real scene prompts of a Turkish "vintage engraving" video (scenes 1 and 9), one image per model, same seed where supported. Prices are fal's own pricing API; the total spent on the comparison was about $0.36.

Look at `samples/model-comparison-scene-1.jpg` and `samples/model-comparison-scene-9.jpg` (current FLUX.1 dev output in the first tile of each).

| Model | fal price | Output | What we saw |
|---|---|---|---|
| **Recraft V4.1 Flash** | **$0.007 / image** | 768×1344 (size request ignored) | Convincing engraving and pen-and-ink detail, leaves calm empty space at the bottom for captions. Best value. |
| Recraft V4.1 | $0.035 / image | 768×1344 | The cleanest, most authentic pen-and-ink look. |
| Seedream V5 Flash | $0.027 / image | 1024×1792 | Richest, most cinematic detail; darker and heavier. |
| Qwen Image 3 | $0.01 / image | 1024×1792 | Good, but took ~100 s per image and added unwanted caption text ("PLATE IV…") and borders. Not offered. |
| Krea V3 | $0.025 / megapixel (~$0.046) | 1024×1792 | Soft and painterly; least true to engraving. |
| GPT Image 2 (low) | usage-billed, about $0.02 | 1024×1792 | Atmospheric and sepia; good for the price. Medium (about $0.07) is smoother and more painterly. |
| GPT Image 2.5 Flare (medium) | usage-billed; fal table $0.0104 at 1024×1536, about $0.016 at 1152×2048 | 1152×2048 | Soft, sepia, painterly; good composition, but the least engraving-like of the finalists. Tested later with the same two scenes (`samples/model-comparison-gpt25-*.jpg`). |
| FLUX.1 dev (previous) | $0.025 / megapixel (~$0.059) | 1152×2048 | Bold, flat, graphic woodcut look. |

15 scenes: Recraft Flash ≈ $0.11, Seedream Flash ≈ $0.41, FLUX.1 dev ≈ $0.89.

## Decision

Default image model: **Recraft V4.1 Flash**. It is about 8× cheaper than FLUX.1 dev and, on these prompts, at least as detailed for engraving. Switch in Settings → Models (the dropdown lists each option with its price per image; changing it marks illustrations stale, nothing regenerates until you approve).

## Caveats

- Recraft returns 768×1344 whatever size is requested, so a 1080×1920 video upscales it about 1.4× (more during zoom). Engraving lines stay readable but are a little softer than a native 1024×1792 image. Seedream Flash is the sharper choice if that matters.
- Only the engraving style was compared. Halftone, risograph and flat-minimal were not tested.
- Recraft takes no seed and no negative prompt, so the "avoid" list is folded into the prompt and "regenerate this scene" gives a new variation by simply asking again.
- Frameflow reads each model's public input schema and sends only the fields it declares, so adding another fal model is a Settings change (custom model ID) when it uses the common fields.

## GPT Image 2.5 pricing (fal's published table, 10 Sep 2026)

Flare and Sunburst cost the same; Sunburst is slower. The price depends on quality and size. Text to image, 1024×1536 portrait: **low $0.0048, medium $0.0104, high $0.0413** (fal's default is high). xhigh is about $0.074 and max about $0.165. Frameflow generates at 1152×2048 (about 1.5× the pixels) and pins medium, so about $0.016 per image, roughly $0.23 for a 15-scene video (low about $0.11, high about $0.93).
