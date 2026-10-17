import sharp from "sharp";
import { renderDemoArtSvg } from "@/shared/demo-art";
import type { ImageProvider, ImageRequest, ImageResult } from "../types";

/** DEMO placeholder art: procedural, generated locally, never calls a paid API. */
export class DemoImageProvider implements ImageProvider {
  readonly id = "demo-image";

  async generate(req: ImageRequest): Promise<ImageResult> {
    if (req.signal?.aborted) throw new Error("Aborted");
    const svg = renderDemoArtSvg({
      style: req.styleId,
      seed: req.seed,
      prompt: req.prompt,
      width: req.width,
      height: req.height,
      label: req.label ?? "DEMO ART",
    });
    const bytes = await sharp(Buffer.from(svg)).png({ compressionLevel: 7 }).toBuffer();
    return {
      bytes,
      mime: "image/png",
      ext: "png",
      width: req.width,
      height: req.height,
      model: "demo-procedural",
      seed: req.seed,
      params: { generator: "procedural-svg", style: req.styleId },
      costUsd: 0,
      costBasis: "estimated",
    };
  }
}
