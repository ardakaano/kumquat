import { handle, json } from "@/lib/api";
import { getSettings } from "@/lib/db/repo";
import { getVoiceProvider } from "@/lib/providers/registry";
import { keyPresent } from "@/lib/providers/types";
import { LANGUAGES } from "@/shared/types";

export const GET = handle(async (req) => {
  const sp = new URL(req.url).searchParams;
  const lang = LANGUAGES.find((l) => l === sp.get("language"));
  const demo = sp.get("demo") === "1";
  const settings = getSettings();
  if (!demo && !keyPresent("ELEVENLABS_API_KEY")) return json({ voices: [], note: "ELEVENLABS_API_KEY is not set." });
  const provider = getVoiceProvider({ demo, settings });
  try {
    return json({ voices: await provider.listVoices(lang), provider: provider.id });
  } catch (e) {
    return json({ voices: [], note: e instanceof Error ? e.message : String(e) });
  }
});
