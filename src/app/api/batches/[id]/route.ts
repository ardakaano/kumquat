import { handle, json, type Ctx } from "@/lib/api";
import { getBatchDetail } from "@/lib/batch";

export const GET = handle(async (_req, { params }: Ctx<{ id: string }>) => {
  const { id } = await params;
  return json(getBatchDetail(id));
});
