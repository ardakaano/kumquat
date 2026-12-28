import { handle, json } from "@/lib/api";
import { getSettings, saveSettings } from "@/lib/db/repo";
import { keyStatus } from "@/lib/providers/types";
import { providerKeyStatus } from "@/lib/providers/registry";
import { assertStyleExists } from "@/lib/styles";
import { AppSettingsSchema } from "@/shared/types";

function payload(settings: ReturnType<typeof getSettings>) {
  return { settings, keys: keyStatus(), providerKeys: providerKeyStatus(settings) };
}

export const GET = handle(async () => json(payload(getSettings())));

export const PUT = handle(async (req) => {
  const data = (await req.json()) as unknown;
  const parsed = AppSettingsSchema.parse(data);
  assertStyleExists(parsed.defaults.style);
  return json(payload(saveSettings(parsed)));
});
