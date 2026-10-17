import { z } from "zod";
import { body, handle, json, type Ctx } from "@/lib/api";
import { getBundle, updateScene } from "@/lib/projects";
import { MOTIONS, STYLE_IDS, TRANSITIONS } from "@/shared/types";

const Patch = z.object({
  visualPrompt: z.string().max(1500).optional(),
  transition: z.enum(TRANSITIONS).optional(),
  motion: z.enum(MOTIONS).optional(),
  styleOverride: z.enum(STYLE_IDS).nullable().optional(),
  notes: z.string().max(600).optional(),
  text: z.string().max(4000).optional(),
  durationMs: z.number().min(800).max(60000).optional(),
});

export const PATCH = handle(async (req, { params }: Ctx<{ id: string; sceneId: string }>) => {
  const { id, sceneId } = await params;
  const input = await body(req, Patch);
  updateScene(id, sceneId, input);
  return json(getBundle(id));
});
