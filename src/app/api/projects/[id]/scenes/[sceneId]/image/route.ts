import { handle, json, type Ctx } from "@/lib/api";
import { ApiError, getBundle, replaceSceneImage } from "@/lib/projects";

export const POST = handle(async (req, { params }: Ctx<{ id: string; sceneId: string }>) => {
  const { id, sceneId } = await params;
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "Attach an image as the `file` field.");
  const out = await replaceSceneImage(id, sceneId, { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) });
  return json({ ...getBundle(id), warning: out.aspectWarning });
});
