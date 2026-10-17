import { z } from "zod";
import { body, handle, json, type Ctx } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { deleteStyle, styleUsage, updateStyle } from "@/lib/styles";
import { findPreset } from "@/shared/styles";

type P = Ctx<{ id: string }>;

export const GET = handle(async (_req, { params }: P) => {
  const { id } = await params;
  const style = findPreset(id);
  if (!style) throw new ApiError(404, "Style not found.", "not_found");
  return json({ style, usage: style.custom ? styleUsage(id) : null });
});

export const PUT = handle(async (req, { params }: P) => {
  const { id } = await params;
  const input = await body(req, z.object({ style: z.unknown() }));
  return json(updateStyle(id, input.style));
});

export const DELETE = handle(async (_req, { params }: P) => {
  const { id } = await params;
  deleteStyle(id);
  return json({ ok: true });
});
