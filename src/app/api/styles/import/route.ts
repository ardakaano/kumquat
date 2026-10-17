import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { importStyles } from "@/lib/styles";

/** One style, an array, or { "styles": [...] } as JSON text. All or nothing. */
export const POST = handle(async (req) => {
  const { text } = await body(req, z.object({ text: z.string().max(500_000) }));
  return json(importStyles(text), 201);
});
