import { z } from "zod";
import { ApiError } from "@/lib/projects";
import { body, handle, json } from "@/lib/api";
import { KEY_NAMES, updateEnvKeys, validateKeyValue, type KeyName } from "@/lib/envfile";
import { keyStatus } from "@/lib/providers/types";

const Body = z.object({
  ANTHROPIC_API_KEY: z.string().max(500).nullable().optional(),
  OPENROUTER_API_KEY: z.string().max(500).nullable().optional(),
  FAL_KEY: z.string().max(500).nullable().optional(),
  ELEVENLABS_API_KEY: z.string().max(500).nullable().optional(),
  TREG_TOKEN: z.string().max(500).nullable().optional(),
});

/** Write-only: key values are saved to .env and never returned, logged or stored in the database. */
export const PUT = handle(async (req) => {
  const input = await body(req, Body);
  const updates: Partial<Record<KeyName, string | null>> = {};
  for (const name of KEY_NAMES) {
    const v = input[name];
    if (v === undefined) continue;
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
  return json({ keys: keyStatus() });
});
