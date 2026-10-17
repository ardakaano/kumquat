import { z } from "zod";
import { body, handle, json, type Ctx } from "@/lib/api";
import { cancelBatch, exportBatch, getBatchDetail, retryFailed } from "@/lib/batch";

const Action = z.object({ action: z.enum(["retry_failed", "cancel", "export"]) });

export const POST = handle(async (req, { params }: Ctx<{ id: string }>) => {
  const { id } = await params;
  const { action } = await body(req, Action);
  if (action === "retry_failed") return json({ retried: retryFailed(id), detail: getBatchDetail(id) });
  if (action === "cancel") return json({ cancelled: cancelBatch(id), detail: getBatchDetail(id) });
  return json({ export: exportBatch(id), detail: getBatchDetail(id) });
});
