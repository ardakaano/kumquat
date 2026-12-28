import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { listAllStyles } from "@/lib/styles";
import { createTemplate, listAllTemplates } from "@/lib/templates";

/** Every template (built-in + the user's), plus the styles a new template can pick. */
export const GET = handle(async () => {
  return json({
    templates: listAllTemplates(),
    styles: listAllStyles().map((s) => ({ id: s.id, name: s.name, custom: Boolean(s.custom) })),
  });
});

const Create = z.object({
  template: z.unknown(),
  source: z.enum(["form", "duplicate", "json"]).default("form"),
});

export const POST = handle(async (req) => {
  const input = await body(req, Create);
  return json(createTemplate(input.template, input.source), 201);
});
