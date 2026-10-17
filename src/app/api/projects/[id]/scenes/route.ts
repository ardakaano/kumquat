import { z } from "zod";
import { body, handle, json, type Ctx } from "@/lib/api";
import { getBundle, mergeWithNext, reorderScenes, splitScene } from "@/lib/projects";

const Op = z.discriminatedUnion("op", [
  z.object({ op: z.literal("split"), sceneId: z.string(), charOffset: z.number().int().min(1) }),
  z.object({ op: z.literal("merge"), sceneId: z.string() }),
  z.object({ op: z.literal("reorder"), order: z.array(z.string()).min(1), unlockScript: z.boolean().optional() }),
]);

export const POST = handle(async (req, { params }: Ctx<{ id: string }>) => {
  const { id } = await params;
  const op = await body(req, Op);
  if (op.op === "split") splitScene(id, op.sceneId, op.charOffset);
  else if (op.op === "merge") mergeWithNext(id, op.sceneId);
  else reorderScenes(id, op.order, op.unlockScript ?? false);
  return json(getBundle(id));
});
