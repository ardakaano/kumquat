import fs from "node:fs";
import path from "node:path";
import type { Language, WordTiming } from "@/shared/types";
import { errorFromStatus, networkError, withTimeout } from "./http";
import {
  ProviderError,
  type SynthesizeRequest,
  type SynthesizeResult,
  type TranscribeRequest,
  type TranscribeResult,
  type TranscriptionProvider,
  type VoiceOption,
  type VoiceProvider,
} from "./types";

const BASE = "https://api.elevenlabs.io";

export interface ElevenLabsConfig {
  apiKey?: string;
  pricePer1kChars: number;
  transcriptionPerMinute?: number;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

/** Collapses character-level alignment into word timings (whitespace-delimited, tags removed). */
export function wordsFromAlignment(a: Alignment): WordTiming[] {
  const words: WordTiming[] = [];
  let cur = "";
  let start = 0;
  let end = 0;
  const flush = () => {
    if (!cur) return;
    words.push({ text: cur, startMs: Math.round(start * 1000), endMs: Math.round(end * 1000) });
    cur = "";
  };
  a.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) return flush();
    if (!cur) start = a.character_start_times_seconds[i];
    cur += ch;
    end = a.character_end_times_seconds[i];
  });
  flush();
  return words.filter((w) => !/^\[[^\]]*\]$/.test(w.text));
}

const supportsLanguageCode = (model: string) => /v[34]|v2_5|flash|turbo/.test(model);

export class ElevenLabsVoiceProvider implements VoiceProvider {
  readonly id = "elevenlabs";
  constructor(private cfg: ElevenLabsConfig) {}

  private get key() {
    const k = this.cfg.apiKey ?? process.env.ELEVENLABS_API_KEY;
    if (!k) throw new ProviderError("ELEVENLABS_API_KEY is not set. Add it to .env or enable DEMO mode.", this.id, "auth");
    return k;
  }

  private get f() {
    return this.cfg.fetchImpl ?? fetch;
  }

  private get base() {
    return this.cfg.baseUrl ?? BASE;
  }

  async listVoices(language?: Language): Promise<VoiceOption[]> {
    try {
      const res = await this.f(`${this.base}/v1/voices`, { headers: { "xi-api-key": this.key }, signal: withTimeout(undefined, 30000) });
      if (!res.ok) throw errorFromStatus(this.id, res.status, await res.text());
      const json = (await res.json()) as { voices: { voice_id: string; name: string; preview_url?: string; labels?: Record<string, string>; verified_languages?: { language: string }[] }[] };
      // Newer models are multilingual, so no voice is hidden; voices tagged for the language come first.
      const all = json.voices.map((v) => ({ id: v.voice_id, label: v.name, language: v.labels?.language ?? v.verified_languages?.[0]?.language, preview: v.preview_url }));
      const matches = (v: { language?: string }) => Boolean(language && v.language?.toLowerCase().startsWith(language));
      return all.sort((a, b) => Number(matches(b)) - Number(matches(a)));
    } catch (e) {
      throw networkError(this.id, e);
    }
  }

  async synthesize(req: SynthesizeRequest, opts: { withAlignment: boolean }): Promise<SynthesizeResult> {
    if (!req.voiceId) throw new ProviderError("No ElevenLabs voice is selected. Choose a voice in the wizard or Settings.", this.id, "bad_request");
    const body: Record<string, unknown> = {
      text: req.text,
      model_id: req.model,
      voice_settings: { stability: req.stability ?? 0.5, similarity_boost: req.similarity ?? 0.75 },
    };
    if (supportsLanguageCode(req.model)) body.language_code = req.language;
    // Request stitching context is not offered for the expressive v3/v4 models; sending it risks a 400.
    if (!/v[34]/.test(req.model)) {
      if (req.previousText) body.previous_text = req.previousText.slice(-400);
      if (req.nextText) body.next_text = req.nextText.slice(0, 400);
    }

    const path = opts.withAlignment ? `/v1/text-to-speech/${encodeURIComponent(req.voiceId)}/with-timestamps` : `/v1/text-to-speech/${encodeURIComponent(req.voiceId)}`;
    try {
      const res = await this.f(`${this.base}${path}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": this.key, "content-type": "application/json", accept: opts.withAlignment ? "application/json" : "audio/mpeg" },
        body: JSON.stringify(body),
        signal: withTimeout(req.signal, 180000),
      });
      if (!res.ok) throw errorFromStatus(this.id, res.status, await res.text());
      const billed = Number(res.headers.get("character-cost"));
      const characters = Number.isFinite(billed) && billed > 0 ? billed : req.text.length;
      const basis = Number.isFinite(billed) && billed > 0 ? "measured-units" : "estimated";
      const requestId = res.headers.get("request-id") ?? undefined;
      const costUsd = (characters / 1000) * this.cfg.pricePer1kChars;
      if (opts.withAlignment) {
        const json = (await res.json()) as { audio_base64: string; alignment?: Alignment; normalized_alignment?: Alignment };
        const alignment = json.alignment ?? json.normalized_alignment;
        return {
          bytes: Buffer.from(json.audio_base64, "base64"),
          mime: "audio/mpeg",
          ext: "mp3",
          words: alignment ? wordsFromAlignment(alignment) : null,
          characters,
          costUsd,
          costBasis: basis,
          requestId,
        };
      }
      return { bytes: Buffer.from(await res.arrayBuffer()), mime: "audio/mpeg", ext: "mp3", words: null, characters, costUsd, costBasis: basis, requestId };
    } catch (e) {
      throw networkError(this.id, e);
    }
  }
}

export class ElevenLabsTranscriptionProvider implements TranscriptionProvider {
  readonly id = "elevenlabs-scribe";
  constructor(private cfg: ElevenLabsConfig) {}

  async transcribe(req: TranscribeRequest): Promise<TranscribeResult> {
    const key = this.cfg.apiKey ?? process.env.ELEVENLABS_API_KEY;
    if (!key) throw new ProviderError("ELEVENLABS_API_KEY is not set; transcription is unavailable.", this.id, "auth");
    const form = new FormData();
    const bytes = fs.readFileSync(req.audioPath);
    form.append("file", new Blob([new Uint8Array(bytes)]), path.basename(req.audioPath));
    form.append("model_id", req.model);
    form.append("language_code", req.language);
    form.append("timestamps_granularity", "word");
    try {
      const f = this.cfg.fetchImpl ?? fetch;
      const res = await f(`${this.cfg.baseUrl ?? BASE}/v1/speech-to-text`, { method: "POST", headers: { "xi-api-key": key }, body: form, signal: withTimeout(req.signal, 300000) });
      if (!res.ok) throw errorFromStatus(this.id, res.status, await res.text());
      const json = (await res.json()) as { text: string; words?: { text: string; start: number; end: number; type?: string }[] };
      const words: WordTiming[] = (json.words ?? [])
        .filter((w) => !w.type || w.type === "word")
        .map((w) => ({ text: w.text, startMs: Math.round(w.start * 1000), endMs: Math.round(w.end * 1000) }));
      const minutes = words.length ? words[words.length - 1].endMs / 60000 : 0;
      return { text: json.text, words, costUsd: minutes * (this.cfg.transcriptionPerMinute ?? 0.4), costBasis: "estimated" };
    } catch (e) {
      throw networkError(this.id, e);
    }
  }
}
