import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { getSettings } from "@/lib/db/repo";
import { ApiError } from "@/lib/errors";
import { ProviderError } from "@/lib/providers/types";
import { draftStyle } from "@/lib/styles";

/** Drafts (does not save) a style from plain words. `ai: true` is a paid Claude call the user clicked for. */
export const POST = handle(async (req) => {
  const input = await body(req, z.object({ name: z.string().max(60).default(""), description: z.string().max(3000), ai: z.boolean().default(false) }));
  try {
    return json(await draftStyle({ ...input, settings: getSettings(), signal: req.signal }));
  } catch (e) {
    if (e instanceof ProviderError) throw new ApiError(502, `Claude could not draft the style: ${e.message}`, "provider_error");
    throw e;
  }
});
