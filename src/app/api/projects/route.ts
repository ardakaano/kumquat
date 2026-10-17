import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { createDraft, getBundle, listCards } from "@/lib/projects";
import {
  CAPTION_STYLES,
  FORMATS,
  INPUT_MODES,
  LANGUAGES,
  ProjectOptionsSchema,
  ProjectSourceSchema,
  STYLE_IDS,
} from "@/shared/types";

export const GET = handle(async (req) => {
  const q = new URL(req.url).searchParams.get("q") ?? undefined;
  return json({ projects: listCards(q) });
});

const CreateSchema = z.object({
  mode: z.enum(INPUT_MODES),
  title: z.string().max(120).optional(),
  language: z.enum(LANGUAGES),
  style: z.enum(STYLE_IDS),
  format: z.enum(FORMATS),
  targetSeconds: z.number().min(10).max(300),
  demo: z.boolean(),
  keepScript: z.boolean().optional(),
  scriptText: z.string().max(60000).optional(),
  source: ProjectSourceSchema.optional(),
  options: ProjectOptionsSchema.partial().extend({ captionStyle: z.enum(CAPTION_STYLES).optional() }).optional(),
});

export const POST = handle(async (req) => {
  const input = await body(req, CreateSchema);
  const project = createDraft(input);
  return json(getBundle(project.id), 201);
});
