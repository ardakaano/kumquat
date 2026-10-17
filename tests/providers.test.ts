import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnthropicScriptProvider } from "@/lib/providers/anthropic";
import { ElevenLabsVoiceProvider, wordsFromAlignment } from "@/lib/providers/elevenlabs";
import { FalImageProvider, shapeInput } from "@/lib/providers/falai";
import { errorFromStatus } from "@/lib/providers/http";
import { ProviderError, redact } from "@/lib/providers/types";
import { getImageProvider, getScriptProvider, getVoiceProvider } from "@/lib/providers/registry";
import { DEFAULT_SETTINGS } from "@/shared/types";

const alignmentFor = (text: string) => ({
  characters: [...text],
  character_start_times_seconds: [...text].map((_, i) => i * 0.05),
  character_end_times_seconds: [...text].map((_, i) => i * 0.05 + 0.05),
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.ELEVENLABS_API_KEY;
  delete process.env.FAL_KEY;
  delete process.env.ANTHROPIC_API_KEY;
});

describe("error mapping", () => {
  it.each([
    [401, "bad key", "auth", false],
    [402, "credit balance is too low", "quota", false],
    [403, "quota exceeded", "quota", false],
    [429, "slow down", "rate_limit", true],
    [422, "flagged by content policy", "content_policy", false],
    [400, "bad field", "bad_request", false],
    [503, "oops", "server", true],
    [504, "gateway", "timeout", true],
  ])("HTTP %i is %s", (status, body, kind, retryable) => {
    const e = errorFromStatus("Test", status, body);
    expect(e.kind).toBe(kind);
    expect(e.retryable).toBe(retryable);
  });
  it("redacts keys from messages", () => {
    process.env.FAL_KEY = "abcdef0123456789abcdef";
    expect(redact("failed with abcdef0123456789abcdef and xi-api-key: zzzzzzzz1234 and sk-ant-api03-ABCDEF")).not.toMatch(/abcdef0123|zzzzzzzz|sk-ant/);
  });
});

describe("ElevenLabs adapter", () => {
  it("collapses character alignment into words and drops audio tags", () => {
    const words = wordsFromAlignment(alignmentFor("Hi [whispers] you."));
    expect(words.map((w) => w.text)).toEqual(["Hi", "you."]);
    expect(words[0]).toMatchObject({ startMs: 0, endMs: 100 });
    expect(words[1].startMs).toBeGreaterThan(words[0].endMs);
  });

  it("requests timestamps, sends the key only as a header, and reports measured units", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({ audio_base64: Buffer.from("fake-mp3").toString("base64"), alignment: alignmentFor("Hello world.") }), {
        status: 200,
        headers: { "content-type": "application/json", "character-cost": "12", "request-id": "req_1" },
      });
    }) as unknown as typeof fetch;
    const p = new ElevenLabsVoiceProvider({ apiKey: "sk_test_secret", pricePer1kChars: 0.2, fetchImpl });
    const out = await p.synthesize({ text: "Hello world.", language: "en", voiceId: "voice123", model: "eleven_v3" }, { withAlignment: true });
    expect(calls[0].url).toContain("/v1/text-to-speech/voice123/with-timestamps");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["xi-api-key"]).toBe("sk_test_secret");
    expect(String(calls[0].init.body)).not.toContain("sk_test_secret");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ model_id: "eleven_v3", language_code: "en" });
    expect(out.words?.map((w) => w.text)).toEqual(["Hello", "world."]);
    expect(out.characters).toBe(12);
    expect(out.costBasis).toBe("measured-units");
    expect(out.costUsd).toBeCloseTo(0.0024, 6);
  });

  it("sends language_code for the v4 family too", async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl = vi.fn(async (_u: unknown, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(Buffer.from("mp3"), { status: 200 });
    }) as unknown as typeof fetch;
    const p = new ElevenLabsVoiceProvider({ apiKey: "k", pricePer1kChars: 0.2, fetchImpl });
    await p.synthesize({ text: "Merhaba", language: "tr", voiceId: "v", model: "eleven_v4" }, { withAlignment: false });
    expect(body).toMatchObject({ model_id: "eleven_v4", language_code: "tr" });
  });

  it("does not send request-stitching context to v3/v4 but does to older models", async () => {
    const seen: Record<string, Record<string, unknown>> = {};
    const fetchImpl = vi.fn(async (_u: unknown, init?: RequestInit) => {
      const b = JSON.parse(String(init?.body));
      seen[b.model_id] = b;
      return new Response(Buffer.from("mp3"), { status: 200 });
    }) as unknown as typeof fetch;
    const p = new ElevenLabsVoiceProvider({ apiKey: "k", pricePer1kChars: 0.2, fetchImpl });
    for (const model of ["eleven_v4", "eleven_v3", "eleven_multilingual_v2"]) {
      await p.synthesize({ text: "Middle line.", previousText: "Before.", nextText: "After.", language: "en", voiceId: "v", model }, { withAlignment: false });
    }
    expect(seen.eleven_v4.previous_text).toBeUndefined();
    expect(seen.eleven_v3.next_text).toBeUndefined();
    expect(seen.eleven_multilingual_v2).toMatchObject({ previous_text: "Before.", next_text: "After." });
  });

  it("falls back to estimated characters when the provider sends no billing header", async () => {
    const fetchImpl = vi.fn(async () => new Response(Buffer.from("mp3"), { status: 200 })) as unknown as typeof fetch;
    const p = new ElevenLabsVoiceProvider({ apiKey: "k", pricePer1kChars: 0.2, fetchImpl });
    const out = await p.synthesize({ text: "Twelve chars", language: "tr", voiceId: "v", model: "eleven_multilingual_v2" }, { withAlignment: false });
    expect(out.costBasis).toBe("estimated");
    expect(out.characters).toBe(12);
    expect(out.words).toBeNull();
  });

  it("surfaces quota and auth failures with actionable, non-retryable errors", async () => {
    const make = (status: number, body: string) => new ElevenLabsVoiceProvider({ apiKey: "k", pricePer1kChars: 0.2, fetchImpl: (async () => new Response(body, { status })) as unknown as typeof fetch });
    await expect(make(401, '{"detail":{"status":"quota_exceeded"}}').synthesize({ text: "a", language: "en", voiceId: "v", model: "m" }, { withAlignment: false })).rejects.toMatchObject({ kind: "quota", retryable: false });
    await expect(make(429, "busy").synthesize({ text: "a", language: "en", voiceId: "v", model: "m" }, { withAlignment: false })).rejects.toMatchObject({ kind: "rate_limit", retryable: true });
  });

  it("refuses to run without a key", async () => {
    const p = new ElevenLabsVoiceProvider({ pricePer1kChars: 0.2 });
    await expect(p.synthesize({ text: "a", language: "en", voiceId: "v", model: "m" }, { withAlignment: false })).rejects.toMatchObject({ kind: "auth" });
  });
});

describe("fal.ai adapter", () => {
  it("passes model, size and seed, downloads the image and records estimated cost", async () => {
    const png = await sharp({ create: { width: 64, height: 96, channels: 3, background: "#889" } }).png().toBuffer();
    let seen: { model: string; input: Record<string, unknown> } | null = null;
    const p = new FalImageProvider({
      imageUsd: 0.05,
      videoPerSecondUsd: 0.07,
      subscribe: async (model, opts) => {
        seen = { model, input: opts.input };
        return { data: { images: [{ url: "https://cdn.example/x.png", content_type: "image/png" }] }, requestId: "req_9" };
      },
      fetchImpl: (async () => new Response(png, { status: 200, headers: { "content-type": "image/png" } })) as unknown as typeof fetch,
    });
    const out = await p.generate({ prompt: "a quiet harbour", negativePrompt: "text", width: 1152, height: 2048, seed: 42, styleId: "sketchy-halftone", model: "fal-ai/flux/dev" });
    expect(seen!.model).toBe("fal-ai/flux/dev");
    expect(seen!.input).toMatchObject({ seed: 42, image_size: { width: 1152, height: 2048 }, num_images: 1 });
    expect(String(seen!.input.prompt)).toContain("Avoid: text");
    expect(out.costBasis).toBe("estimated");
    expect(out.costUsd).toBe(0.05);
    expect(out.requestId).toBe("req_9");
    expect(out.bytes.length).toBe(png.length);
  });

  it("maps an exhausted balance to a quota error and a blocked image to a policy error", async () => {
    const quota = new FalImageProvider({ imageUsd: 0.05, videoPerSecondUsd: 0.07, subscribe: async () => { throw Object.assign(new Error("x"), { status: 403, body: { detail: "Exhausted balance. Top up your balance" } }); } });
    await expect(quota.generate({ prompt: "p", width: 64, height: 64, seed: 1, styleId: "sketchy-halftone", model: "m" })).rejects.toMatchObject({ kind: "quota" });
    const blocked = new FalImageProvider({ imageUsd: 0.05, videoPerSecondUsd: 0.07, subscribe: async () => ({ data: { images: [] }, requestId: "r" }) });
    await expect(blocked.generate({ prompt: "p", width: 64, height: 64, seed: 1, styleId: "sketchy-halftone", model: "m" })).rejects.toMatchObject({ kind: "content_policy" });
  });

  it("needs FAL_KEY", async () => {
    const p = new FalImageProvider({ imageUsd: 0.05, videoPerSecondUsd: 0.07 });
    await expect(p.generate({ prompt: "p", width: 64, height: 64, seed: 1, styleId: "sketchy-halftone", model: "m" })).rejects.toBeInstanceOf(ProviderError);
  });
});

describe("Anthropic adapter", () => {
  const scenes = [
    { index: 0, text: "In the 1450s a goldsmith built a machine." },
    { index: 1, text: "Books became cheap." },
  ];

  it("uses model output but falls back locally for scenes it skipped, and forces a cut on scene one", async () => {
    const parse = vi.fn(async () => ({
      parsed_output: { scenes: [{ index: 0, visualPrompt: "A goldsmith at a wooden press in a dim workshop", motion: "zoom-in", transition: "wipe" }] },
      usage: { input_tokens: 120, output_tokens: 60 },
    }));
    const p = new AnthropicScriptProvider({ model: "claude-test", client: { messages: { parse } } as never });
    const { directions, usage } = await p.directScenes({ script: "x", scenes, language: "en", styleId: "sketchy-halftone", title: "T" });
    expect(directions[0].visualPrompt).toContain("goldsmith");
    expect(directions[0].transition).toBe("cut");
    expect(directions[1].visualPrompt.length).toBeGreaterThan(10);
    expect(usage).toEqual({ inputTokens: 120, outputTokens: 60 });
    const sent = parse.mock.calls[0] as unknown as [{ model: string; output_config: unknown }];
    expect(sent[0].model).toBe("claude-test");
    expect(sent[0].output_config).toBeTruthy();
  });

  it("never accepts a source URL that was not actually found", async () => {
    const parse = vi.fn(async () => ({
      parsed_output: {
        title: "Gutenberg",
        script: "A goldsmith built a press.",
        summary: "s",
        claims: [
          { text: "Real claim", sourceUrl: "https://real.example/article", sourceTitle: "Real" },
          { text: "Invented claim", sourceUrl: "https://made-up.example/x", sourceTitle: "Fake" },
          { text: "No source", sourceUrl: null, sourceTitle: null },
        ],
      },
      usage: { input_tokens: 1, output_tokens: 1 },
    }));
    const create = vi.fn(async () => ({
      content: [
        { type: "server_tool_use", name: "web_search" },
        { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://real.example/article#frag", title: "Real" }] },
        { type: "text", text: "Gutenberg built a press.", citations: [{ url: "https://real.example/article", title: "Real" }] },
      ],
      usage: { input_tokens: 10, output_tokens: 10 },
    }));
    const p = new AnthropicScriptProvider({ model: "claude-test", client: { messages: { parse, create } } as never });
    const out = await p.draft({ kind: "topic", language: "en", targetWords: 100, topic: "Gutenberg", research: true });
    expect(out.claims.map((c) => [c.text, c.verified])).toEqual([["Real claim", true], ["Invented claim", false], ["No source", false]]);
    expect(out.claims[1].sourceUrl).toBeNull();
    const tools = (create.mock.calls[0] as unknown as [{ tools: { type: string }[] }])[0].tools;
    expect(tools[0].type).toMatch(/^web_search/);
  });

  it("without research every claim is unverified", async () => {
    const parse = vi.fn(async () => ({ parsed_output: { title: "T", script: "Body.", summary: "", claims: [{ text: "c", sourceUrl: "https://x.example", sourceTitle: "x" }] }, usage: {} }));
    const p = new AnthropicScriptProvider({ model: "m", client: { messages: { parse } } as never });
    const out = await p.draft({ kind: "topic", language: "tr", targetWords: 80, topic: "Konu" });
    expect(out.claims[0].verified).toBe(false);
  });

  it("drafts a style from words with a small, bounded structured call", async () => {
    const style = { name: "Minyatür", tagline: "Flat Ottoman miniature.", prompt: "ottoman miniature painting, flat perspective, gold leaf", negative: "text, watermark, lettering, photo", basedOn: "vintage-engraving", palette: { paper: "#F1E6CC", ink: "#2A1E14", accent: "#B0302A", accent2: "#1F2D5A", muted: "#9C8A6A" }, caption: { style: "classic", uppercase: false, color: "#F1E6CC", highlight: "#D4A84A", plate: "#2A1E14" }, motion: ["zoom-in"] };
    const parse = vi.fn(async () => ({ parsed_output: style, usage: { input_tokens: 900, output_tokens: 400 } }));
    const p = new AnthropicScriptProvider({ model: "claude-test", client: { messages: { parse } } as never });
    const out = await p.draftStyle({ name: "Minyatür", description: "Osmanlı minyatürü, altın varak", builtIns: [{ id: "vintage-engraving", name: "Vintage Engraving", tagline: "x" }] });
    expect(out.style.prompt).toMatch(/ottoman miniature/);
    expect(out.usage).toEqual({ inputTokens: 900, outputTokens: 400 });
    const sent = (parse.mock.calls[0] as unknown as [{ max_tokens: number; system: string; messages: { content: string }[] }])[0];
    expect(sent.max_tokens).toBeLessThanOrEqual(1200);
    expect(sent.system).toMatch(/No subject matter/);
    expect(sent.messages[0].content).toContain("altın varak");
  });

  it("requires a key when no client is injected", async () => {
    const p = new AnthropicScriptProvider({ model: "m" });
    await expect(p.rewrite({ script: "a", language: "en", mode: "polish" })).rejects.toMatchObject({ kind: "auth" });
  });
});

describe("provider registry", () => {
  it("demo projects never receive a paid provider, even when keys exist", () => {
    process.env.FAL_KEY = "x".repeat(20);
    process.env.ELEVENLABS_API_KEY = "y".repeat(20);
    process.env.ANTHROPIC_API_KEY = "z".repeat(20);
    expect(getImageProvider({ demo: true, settings: DEFAULT_SETTINGS }).id).toBe("demo-image");
    expect(getVoiceProvider({ demo: true, settings: DEFAULT_SETTINGS }).id).toBe("demo-voice");
    expect(getScriptProvider({ demo: true, settings: DEFAULT_SETTINGS }).id).toBe("local");
  });
  it("live projects never silently fall back to demo providers", () => {
    expect(() => getImageProvider({ demo: false, settings: DEFAULT_SETTINGS })).toThrow(/FAL_KEY/);
    expect(() => getVoiceProvider({ demo: false, settings: DEFAULT_SETTINGS })).toThrow(/ELEVENLABS_API_KEY/);
    expect(() => getScriptProvider({ demo: false, settings: DEFAULT_SETTINGS, requireReal: true })).toThrow(/ANTHROPIC_API_KEY/);
  });
});


describe("fal input shaping (one adapter, many models)", () => {
  const req = { prompt: "an engraving of a lighthouse", negativePrompt: "text, watermark", width: 1152, height: 2048, seed: 9, model: "x/y" };
  const keys = (...k: string[]) => new Set(k);

  it("sends only what the model declares: Recraft has no seed or negative prompt, so the avoid list moves into the prompt", () => {
    const input = shapeInput(req, keys("prompt", "image_size", "enable_safety_checker", "colors", "background_color"));
    expect(input).toEqual({ prompt: "an engraving of a lighthouse. Avoid: text, watermark.", image_size: { width: 1152, height: 2048 }, enable_safety_checker: true });
    expect(input).not.toHaveProperty("seed");
    expect(input).not.toHaveProperty("num_images");
  });
  it("uses negative_prompt and seed when the model supports them", () => {
    const input = shapeInput(req, keys("prompt", "negative_prompt", "seed", "image_size", "output_format", "enable_safety_checker"));
    expect(input).toMatchObject({ prompt: "an engraving of a lighthouse", negative_prompt: "text, watermark", seed: 9, output_format: "png" });
  });
  it("never lets a quality-billed model fall back to its most expensive tier", () => {
    expect(shapeInput(req, keys("prompt", "image_size", "quality", "num_images")).quality).toBe("medium");
  });
  it("maps size to aspect ratio for models that take no pixel size", () => {
    const portrait = shapeInput(req, keys("prompt", "aspect_ratio", "resolution", "seed", "num_images"));
    expect(portrait).toMatchObject({ aspect_ratio: "9:16", resolution: "1K", seed: 9 });
    expect(portrait).not.toHaveProperty("image_size");
    expect(shapeInput({ ...req, width: 2048, height: 1152 }, keys("prompt", "aspect_ratio")).aspect_ratio).toBe("16:9");
  });
  it("falls back to the classic FLUX-style request when the schema cannot be read", () => {
    const flux = shapeInput({ ...req, model: "fal-ai/flux/dev" }, null);
    expect(flux).toMatchObject({ image_size: { width: 1152, height: 2048 }, num_images: 1, seed: 9, enable_safety_checker: true, output_format: "png" });
    expect(String(flux.prompt)).toContain("Avoid: text, watermark.");
    expect(shapeInput({ ...req, model: "other/model" }, null)).toHaveProperty("negative_prompt", "text, watermark");
  });
});
