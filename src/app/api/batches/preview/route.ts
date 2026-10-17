import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { previewBatch } from "@/lib/batch";

export const POST = handle(async (req) => {
  const { csv, demo, imageModel } = await body(req, z.object({ csv: z.string().max(2_000_000), demo: z.boolean().default(false), imageModel: z.string().max(200).default("") }));
  return json(previewBatch(csv, { demo, imageModel }));
});
