import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { previewBatch } from "@/lib/batch";

export const POST = handle(async (req) => {
  const { csv, demo } = await body(req, z.object({ csv: z.string().max(2_000_000), demo: z.boolean().default(false) }));
  return json(previewBatch(csv, { demo }));
});
