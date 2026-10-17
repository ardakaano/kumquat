import { z } from "zod";
import { body, handle, json, type Ctx } from "@/lib/api";
import { deleteProjectById, getBundle, updateProject } from "@/lib/projects";
import { CAPTION_STYLES, FORMATS, LANGUAGES, ProjectOptionsSchema, ProjectSourceSchema, STYLE_IDS } from "@/shared/types";

type P = Ctx<{ id: string }>;

export const GET = handle(async (_req, { params }: P) => {
  const { id } = await params;
  return json(getBundle(id));
});

const PatchSchema = z.object({
  title: z.string().max(120).optional(),
  language: z.enum(LANGUAGES).optional(),
  style: z.enum(STYLE_IDS).optional(),
  format: z.enum(FORMATS).optional(),
  targetSeconds: z.number().min(10).max(300).optional(),
  demo: z.boolean().optional(),
  keepScript: z.boolean().optional(),
  scriptText: z.string().max(60000).optional(),
  scriptLabel: z.string().max(120).optional(),
  options: ProjectOptionsSchema.partial().extend({ captionStyle: z.enum(CAPTION_STYLES).optional() }).optional(),
  source: ProjectSourceSchema.partial().optional(),
});

export const PATCH = handle(async (req, { params }: P) => {
  const { id } = await params;
  const input = await body(req, PatchSchema);
  updateProject(id, input);
  return json(getBundle(id));
});

export const DELETE = handle(async (_req, { params }: P) => {
  const { id } = await params;
  deleteProjectById(id);
  return json({ ok: true });
});
