import { z } from "zod";
import { ApiError } from "@/lib/projects";
import { body, handle, json } from "@/lib/api";
import { isWritableEnvKey, updateEnvKeys, validateKeyValue } from "@/lib/envfile";
import { keyStatus } from "@/lib/providers/types";
import { getSettings } from "@/lib/db/repo";
import { providerKeyStatus } from "@/lib/providers/registry";

/** Any write-only env var Kumquat manages: the core keys plus KUMQUAT_LOCAL_API_KEY and KUMQUAT_PROVIDER_<ID>_API_KEY. */
const Body = z.record(z.string().min(1).max(80), z.union([z.string().max(500), z.null()]));

/** Write-only: key values are saved to .env and never returned, logged or stored in the database. */
export const PUT = handle(async (req) => {
  const input = await body(req, Body);
  const updates: Record<string, string | null> = {};
  for (const [name, v] of Object.entries(input)) {
    if (!isWritableEnvKey(name)) throw new ApiError(400, `Unknown key name: ${name}`, "invalid_key");
    if (v === null || v.trim() === "") updates[name] = null;
    else {
      try {
        updates[name] = validateKeyValue(name, v);
      } catch (e) {
        throw new ApiError(400, e instanceof Error ? e.message : String(e), "invalid_key");
      }
    }
  }
  if (!Object.keys(updates).length) throw new ApiError(400, "Nothing to save.", "empty");
  updateEnvKeys(updates);
  const settings = getSettings();
  return json({ keys: keyStatus(), providerKeys: providerKeyStatus(settings) });
});
