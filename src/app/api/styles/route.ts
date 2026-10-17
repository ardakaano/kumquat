import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { getSettings } from "@/lib/db/repo";
import { keyPresent } from "@/lib/providers/types";
import { createStyle, listAllStyles, styleDraftCostUsd, styleUsage } from "@/lib/styles";

/** Every style: the four built-in ones, then the user's own with how much they are used. */
export const GET = handle(async () => {
  const styles = listAllStyles().map((s) => (s.custom ? { ...s, usage: styleUsage(s.id) } : s));
  return json({ styles, ai: { available: keyPresent("ANTHROPIC_API_KEY"), estimateUsd: Number(styleDraftCostUsd(getSettings()).toFixed(3)) } });
});

const Create = z.object({
  style: z.unknown(),
  source: z.enum(["text", "ai", "json", "duplicate", "image"]).default("json"),
});

export const POST = handle(async (req) => {
  const input = await body(req, Create);
  return json(createStyle(input.style, input.source), 201);
});
