import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { importTemplates } from "@/lib/templates";

/** One template, an array, or { "templates": [...] } as JSON text. All or nothing. */
export const POST = handle(async (req) => {
  const { text } = await body(req, z.object({ text: z.string().max(200_000) }));
  return json(importTemplates(text), 201);
});
