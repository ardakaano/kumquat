import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { createBatch, listBatches } from "@/lib/batch";

export const GET = handle(async () => json({ batches: listBatches() }));

const Create = z.object({
  csv: z.string().min(10).max(2_000_000),
  name: z.string().max(80).default("Untitled batch"),
  demo: z.boolean().default(false),
  maxParallel: z.number().int().min(1).max(4).default(1),
  maxSpendCents: z.number().int().min(0).nullable().default(null),
  confirmed: z.boolean().default(false),
  imageModel: z.string().max(200).default(""),
  voices: z.partialRecord(z.enum(["tr", "en"]), z.string().max(200)).default({}),
  voiceLabels: z.partialRecord(z.enum(["tr", "en"]), z.string().max(200)).default({}),
});

export const POST = handle(async (req) => {
  const input = await body(req, Create);
  const out = await createBatch(input.csv, input);
  return json({ batchId: out.batch.id, results: out.results }, 201);
});
