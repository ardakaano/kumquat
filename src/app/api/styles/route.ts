import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { getSettings } from "@/lib/db/repo";
import { hasScriptKey } from "@/lib/providers/registry";
import { activeScriptModel } from "@/shared/llm-models";
import { createStyle, listAllStyles, styleDraftCostUsd, styleUsage } from "@/lib/styles";

/** Every style: the four built-in ones, then the user's own with how much they are used. */
export const GET = handle(async () => {
  const styles = listAllStyles().map((s) => (s.custom ? { ...s, usage: styleUsage(s.id) } : s));
  const settings = getSettings();
  return json({
    styles,
    ai: {
      available: hasScriptKey(settings),
      estimateUsd: Number(styleDraftCostUsd(settings).toFixed(3)),
      provider: activeScriptModel(settings).providerLabel,
    },
  });
});

const Create = z.object({
  style: z.unknown(),
  source: z.enum(["text", "ai", "json", "duplicate", "image"]).default("json"),
});

export const POST = handle(async (req) => {
  const input = await body(req, Create);
  return json(createStyle(input.style, input.source), 201);
});
