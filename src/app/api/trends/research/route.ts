import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { researchTrends } from "@/lib/trends";
import { TREND_INDUSTRIES, TREND_REGIONS } from "@/shared/trends";

const Research = z.object({
  query: z.string().trim().min(2).max(120),
  region: z.enum(TREND_REGIONS),
  industry: z.enum(TREND_INDUSTRIES).default(""),
  includeVideos: z.boolean().default(true),
});

/** Fetch TikTok trend signals through treg and turn them into video ideas with the selected writing model. */
export const POST = handle(async (req) => {
  const input = await body(req, Research);
  return json({ report: await researchTrends({ ...input, signal: req.signal }) });
});
