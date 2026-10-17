import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CACHE_DIR, ensureDir } from "../../paths";
import { FFMPEG, run } from "../../media/ffmpeg";
import { estimateSpeakingMs, wordTokens } from "@/shared/script";
import type { Language } from "@/shared/types";
import type { SynthesizeRequest, SynthesizeResult, VoiceOption, VoiceProvider } from "../types";

const SAY_VOICES: Record<Language, { id: string; label: string }[]> = {
  tr: [{ id: "demo:Yelda", label: "Yelda (macOS system voice)" }],
  en: [
    { id: "demo:Samantha", label: "Samantha (macOS system voice)" },
    { id: "demo:Daniel", label: "Daniel (macOS system voice, UK)" },
  ],
};

function sayAvailable() {
  return process.platform === "darwin" && fs.existsSync("/usr/bin/say");
}

function runSay(args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/say", args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (c) => (err += c.toString()));
    signal?.addEventListener("abort", () => child.kill("SIGKILL"), { once: true });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`say failed: ${err.trim() || code}`))));
  });
}

/**
 * DEMO voice: real speech from the macOS system voice (or a synthetic tone fallback elsewhere).
 * It has no alignment output, so the pipeline synthesises scene by scene and measures each file.
 */
export const DEMO_VOICE_IDS = Object.values(SAY_VOICES).flatMap((vs) => vs.map((v) => v.id));
export const PREVIEW_TEXT: Record<Language, string> = {
  en: "Hello. This is how your narration will sound.",
  tr: "Merhaba. Anlatımınız bu sesle okunacak.",
};

export class DemoVoiceProvider implements VoiceProvider {
  readonly id = "demo-voice";

  async listVoices(language?: Language): Promise<VoiceOption[]> {
    const langs: Language[] = language ? [language] : ["tr", "en"];
    return langs.flatMap((l) =>
      SAY_VOICES[l].map((v) => ({ ...v, language: l, preview: `/api/voices/preview?voice=${encodeURIComponent(v.id)}&language=${l}` })),
    );
  }

  async synthesize(req: SynthesizeRequest): Promise<SynthesizeResult> {
    const tmp = ensureDir(path.join(CACHE_DIR, "tmp"));
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const wav = path.join(tmp, `demo-${stamp}.wav`);
    const text = req.text.replace(/\s+/g, " ").trim();
    try {
      if (sayAvailable()) {
        const requested = req.voiceId?.startsWith("demo:") ? req.voiceId : "";
        const voice = (requested || SAY_VOICES[req.language][0].id).replace(/^demo:/, "");
        const aiff = path.join(tmp, `demo-${stamp}.aiff`);
        const txt = path.join(tmp, `demo-${stamp}.txt`);
        fs.writeFileSync(txt, text);
        try {
          await runSay(["-v", voice, "-r", req.language === "tr" ? "165" : "175", "-o", aiff, "-f", txt], req.signal);
          await run(FFMPEG, ["-y", "-v", "error", "-i", aiff, "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le", wav], { signal: req.signal });
        } finally {
          fs.rmSync(aiff, { force: true });
          fs.rmSync(txt, { force: true });
        }
      } else {
        const tokens = wordTokens(text).length;
        const seconds = Math.max(1, estimateSpeakingMs(text, 150) / 1000);
        await run(
          FFMPEG,
          ["-y", "-v", "error", "-f", "lavfi", "-i", `sine=frequency=190:duration=${seconds.toFixed(2)}`, "-af", `tremolo=f=${Math.max(2, tokens / seconds).toFixed(2)}:d=0.9,volume=0.25`, "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le", wav],
          { signal: req.signal },
        );
      }
      return { bytes: fs.readFileSync(wav), mime: "audio/wav", ext: "wav", words: null, characters: text.length, costUsd: 0, costBasis: "estimated" };
    } finally {
      fs.rmSync(wav, { force: true });
    }
  }
}
