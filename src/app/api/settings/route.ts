import { handle, json } from "@/lib/api";
import { getSettings, saveSettings } from "@/lib/db/repo";
import { keyStatus } from "@/lib/providers/types";
import { assertStyleExists } from "@/lib/styles";
import { AppSettingsSchema } from "@/shared/types";

export const GET = handle(async () => json({ settings: getSettings(), keys: keyStatus() }));

export const PUT = handle(async (req) => {
  const data = (await req.json()) as unknown;
  const parsed = AppSettingsSchema.parse(data);
  assertStyleExists(parsed.defaults.style);
  return json({ settings: saveSettings(parsed), keys: keyStatus() });
});
