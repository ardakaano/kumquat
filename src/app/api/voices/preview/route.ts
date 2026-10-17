import fs from "node:fs";
import path from "node:path";
import { handle } from "@/lib/api";
import { serveFileResponse } from "@/lib/http/serveFile";
import { CACHE_DIR, ensureDir } from "@/lib/paths";
import { ApiError } from "@/lib/projects";
import { DEMO_VOICE_IDS, DemoVoiceProvider, PREVIEW_TEXT } from "@/lib/providers/demo/voice";
import { LANGUAGES } from "@/shared/types";

/** A short, free sample of a DEMO (system) voice so it can be heard before it is confirmed. */
export const GET = handle(async (req) => {
  const sp = new URL(req.url).searchParams;
  const voice = sp.get("voice") ?? "";
  const language = LANGUAGES.find((l) => l === sp.get("language"));
  if (!DEMO_VOICE_IDS.includes(voice) || !language) throw new ApiError(400, "Unknown demo voice or language.");
  const dir = ensureDir(path.join(CACHE_DIR, "voice-previews"));
  const file = path.join(dir, `${voice.replace(/[^A-Za-z]/g, "_")}-${language}.wav`);
  if (!fs.existsSync(file)) {
    const out = await new DemoVoiceProvider().synthesize({ text: PREVIEW_TEXT[language], language, voiceId: voice, model: "demo-system-voice" });
    fs.writeFileSync(file, out.bytes);
  }
  return serveFileResponse(file, req, { cache: "private, max-age=86400" });
});
