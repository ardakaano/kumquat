import { z } from "zod";
import { body, handle, json, type Ctx } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { deleteTemplate, findTemplate, updateTemplate } from "@/lib/templates";

type P = Ctx<{ id: string }>;

export const GET = handle(async (_req, { params }: P) => {
  const { id } = await params;
  const template = findTemplate(id);
  if (!template) throw new ApiError(404, "Template not found.", "not_found");
  return json({ template });
});

export const PUT = handle(async (req, { params }: P) => {
  const { id } = await params;
  const input = await body(req, z.object({ template: z.unknown() }));
  return json(updateTemplate(id, input.template));
});

export const DELETE = handle(async (_req, { params }: P) => {
  const { id } = await params;
  deleteTemplate(id);
  return json({ ok: true });
});
