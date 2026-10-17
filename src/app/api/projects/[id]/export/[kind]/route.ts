import { handle, type Ctx } from "@/lib/api";
import { serveFileResponse } from "@/lib/http/serveFile";
import { getAsset, getProject, listAssets } from "@/lib/db/repo";
import { ApiError } from "@/lib/projects";
import { safeProjectPath } from "@/lib/paths";
import { slugify } from "@/shared/script";

export const GET = handle(async (req, { params }: Ctx<{ id: string; kind: string }>) => {
  const { id, kind } = await params;
  const project = getProject(id);
  if (!project) throw new ApiError(404, "Project not found");
  const slug = slugify(project.title, 40);
  const r = project.render;
  let assetId: string | null = null;
  let name = "";
  if (kind === "mp4") {
    assetId = r?.videoAssetId ?? null;
    name = `${slug}.mp4`;
  } else if (kind === "srt") {
    assetId = r?.srtAssetId ?? null;
    name = `${slug}.srt`;
  } else if (kind === "audio") {
    assetId = r?.narrationAssetId ?? null;
    name = `${slug}-narration.${getAsset(assetId ?? "")?.relPath.split(".").pop() ?? "mp3"}`;
  } else if (kind === "manifest") {
    assetId = r?.manifestAssetId ?? null;
    name = `${slug}-manifest.json`;
  } else if (kind === "zip") {
    assetId = listAssets(id, "zip").at(-1)?.id ?? null;
    name = `${slug}-package.zip`;
  } else throw new ApiError(400, "Unknown export kind. Use mp4, srt, audio, manifest or zip.");
  const asset = assetId ? getAsset(assetId) : null;
  if (!asset) throw new ApiError(404, kind === "zip" ? "Build the project package first." : "Nothing has been rendered yet.");
  return serveFileResponse(safeProjectPath(id, asset.relPath), req, { download: name });
});
