import { handle, json, type Ctx } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { deleteTrendReport, listTrendReports, readTrendReport } from "@/lib/trends";

/** One saved Trend Radar report from the local history. */
export const GET = handle(async (_req, { params }: Ctx<{ id: string }>) => {
  const { id } = await params;
  const report = readTrendReport(id);
  if (!report) throw new ApiError(404, "That report is not in the local history any more.", "not_found");
  return json({ report });
});

/** Delete one saved report and return the updated history list. */
export const DELETE = handle(async (_req, { params }: Ctx<{ id: string }>) => {
  const { id } = await params;
  if (!deleteTrendReport(id)) throw new ApiError(404, "That report is not in the local history any more.", "not_found");
  return json({ reports: listTrendReports() });
});
