import { handle, type Ctx } from "@/lib/api";
import { serveFileResponse } from "@/lib/http/serveFile";
import { ApiError, getAssetForProject } from "@/lib/projects";
import { safeProjectPath } from "@/lib/paths";

const SERVABLE = new Set(["image", "audio", "audio-normalized", "music", "video", "thumbnail", "srt", "waveform", "reference", "manifest", "zip"]);

async function serve(req: Request, { params }: Ctx<{ id: string; assetId: string }>) {
  const { id, assetId } = await params;
  const asset = getAssetForProject(id, assetId);
  if (!asset || !SERVABLE.has(asset.kind)) throw new ApiError(404, "Asset not found");
  return serveFileResponse(safeProjectPath(id, asset.relPath), req, {
    cache: asset.kind === "image" || asset.kind === "thumbnail" ? "private, max-age=31536000, immutable" : "private, no-cache",
  });
}

export const GET = handle(serve);
export const HEAD = handle(serve);
