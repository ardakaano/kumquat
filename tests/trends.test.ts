import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { getSettings, saveSettings } from "@/lib/db/repo";
import { callTregTool, TregError } from "@/lib/treg";
import { clearLastTrendReport, deleteTrendReport, listTrendReports, parseSearchVideos, parseTrendingHashtags, parseTrendingSearches, parseViralSounds, readLastTrendReport, readTrendReport, researchTrends } from "@/lib/trends";
import { testKey } from "@/lib/keytest";
import { parseVideoIdeasLoose } from "@/lib/providers/openrouter";
import { DEFAULT_SETTINGS, type AppSettings } from "@/shared/types";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const TREND_TERMS = {
  data: { trending_search_words: [{ trendingSearchWord: "ottoman coffee", trendingSearchWordType: "1" }, { trendingSearchWord: "slow mornings" }] },
};
const TREND_TAGS = {
  output: {
    found: true,
    data: {
      items: [
        { hashtag: "ottomancoffee", rank: 1, posts: 12000, views: 500000, topCreators: [{ handle: "historian", followers: 5000 }] },
        { hashtag: "#coffeeritual", rank: 2, posts: 3400, views: 90000 },
      ],
    },
  },
};
const TREND_SOUNDS = {
  data: { music_list: [{ music_info: { title: "Coffee House", author: "Brew Crew", user_count: 12000 }, trend: 4 }] },
};
const TREND_VIDEOS = {
  output: {
    videos: [
      {
        description: "Why coffee houses changed Europe #coffee #history",
        author: { name: "historian", followers: 12000 },
        url: "https://www.tiktok.com/@historian/video/123",
        post_id: "123",
        stats: { plays: 120000, likes: 5400, comments: 80 },
        hashtags: ["coffee", "history"],
      },
    ],
  },
};

function idea(overrides: Record<string, unknown> = {}) {
  return {
    title: "Coffee house conspiracy",
    hook: "In 1554, two strangers opened a shop that would soon worry the sultan.",
    topic: "How Ottoman coffee houses became places where ideas travelled",
    angle: "Coffee houses as the first public opinion engine of Istanbul",
    audience: "curious history readers",
    whyNow: "Rides the #ottomancoffee and #coffeeritual signals and the 'ottoman coffee' search term.",
    format: "45s vertical explainer",
    styleId: "vintage-engraving",
    styleNote: "Engraving detail suits the historical subject.",
    captionNote: "Bold ALL CAPS captions with a soft box.",
    outline: ["Hook", "First coffee house", "Why authorities worried", "Legacy"],
    hashtags: ["#ottomancoffee", "coffeehistory"],
    sound: "Coffee House",
    callToAction: "Follow for more history behind everyday rituals.",
    ...overrides,
  };
}

function mockNetwork(handlers?: {
  hashtagsStatus?: number;
  hashtagsError?: string;
  omitIdeas?: boolean;
  llm?: (callIndex: number) => { content: string; finishReason?: string };
}) {
  const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  let llmCalls = 0;
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init?.method ?? "GET", headers, body });

    if (url.startsWith("https://treg.to/call/tikhub.tiktok-web-fetch-trending-searchwords")) {
      return json(TREND_TERMS, 200, { "x-treg-cost-micro": "1000", "x-treg-call-id": "call_search" });
    }
    if (url.startsWith("https://treg.to/call/anyapi.tiktok.trending_hashtags")) {
      if (handlers?.hashtagsStatus) {
        return json({ detail: handlers.hashtagsError ?? "boom" }, handlers.hashtagsStatus, { "x-treg-error": "1", "x-treg-error-code": "provider_error" });
      }
      return json(TREND_TAGS, 200, { "x-treg-cost-micro": "1200", "x-treg-call-id": "call_tags" });
    }
    if (url.startsWith("https://treg.to/call/tikhub.tiktok-app-v3-fetch-music-chart-list")) {
      return json(TREND_SOUNDS, 200, { "x-treg-cost-micro": "1000", "x-treg-call-id": "call_sounds" });
    }
    if (url.startsWith("https://treg.to/call/treg.tiktok.search.videos")) {
      return json(TREND_VIDEOS, 200, { "x-treg-cost-micro": "3000", "x-treg-call-id": "call_videos" });
    }
    if (url === "https://openrouter.ai/api/v1/chat/completions") {
      const defaultContent = handlers?.omitIdeas ? "not json at all" : JSON.stringify({ ideas: [idea(), idea({ title: "Second idea", hashtags: ["coffee"], styleId: "minimal-illustrated" })] });
      const reply = handlers?.llm?.(llmCalls) ?? { content: defaultContent };
      llmCalls++;
      return json({ choices: [{ message: { content: reply.content }, finish_reason: reply.finishReason ?? "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 800 } });
    }
    if (url === "https://treg.to/auth/me") {
      return json({ org: "kibele", role: "owner", email: "hidden@example.com" });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchImpl);
  return { fetchImpl, calls };
}

let original: AppSettings;

beforeEach(() => {
  original = getSettings();
  process.env.TREG_TOKEN = "treg_test_token_1234567890";
  process.env.OPENROUTER_API_KEY = "sk-or-v1-test-key-1234567890";
  clearLastTrendReport();
  saveSettings({
    ...original,
    models: { ...original.models, scriptProvider: "openrouter", openRouterModel: "deepseek/deepseek-v4.1-flash-1214" },
    prices: { ...original.prices, openRouterInputPerMTokUsd: 0.02, openRouterOutputPerMTokUsd: 0.1 },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TREG_TOKEN;
  delete process.env.OPENROUTER_API_KEY;
  saveSettings(original);
  clearLastTrendReport();
});

describe("treg client", () => {
  it("sends the user's token and cap, reads actual cost from headers, and never leaks the token", async () => {
    const { calls } = mockNetwork();
    const res = await callTregTool({ id: "tikhub.tiktok-web-fetch-trending-searchwords", method: "GET", query: { scene: 1, q: "a b" }, maxCostUsd: 0.01 });
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url).toBe("https://treg.to/call/tikhub.tiktok-web-fetch-trending-searchwords?scene=1&q=a+b");
    expect(calls[0].headers["x-treg-token"]).toBe("treg_test_token_1234567890");
    expect(calls[0].headers["x-treg-route-max-cost"]).toBe("0.01");
    expect(res.costMicro).toBe(1000);
    expect(res.costUsd).toBe(0.001);
    expect(res.callId).toBe("call_search");
    expect(JSON.stringify(res.data)).not.toContain("treg_test_token");
  });

  it("POSTs JSON bodies and maps 402 balance and 401 token errors to actionable messages", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return json({ detail: "insufficient_balance", balance_micro: 0 }, 402, { "x-treg-error": "1", "x-treg-error-code": "insufficient_balance" });
    }));
    await expect(callTregTool({ id: "anyapi.tiktok.trending_hashtags", method: "POST", body: { region: "TR" }, maxCostUsd: 0.02 })).rejects.toMatchObject({ status: 402, name: "TregError" });
    expect(bodies[0]).toEqual({ region: "TR" });

    vi.stubGlobal("fetch", vi.fn(async () => json({ detail: "not_authenticated" }, 401, { "x-treg-error": "1", "x-treg-error-code": "not_authenticated" })));
    const err = (await callTregTool({ id: "x", maxCostUsd: 0.01 }).catch((e) => e)) as TregError;
    expect(err).toBeInstanceOf(TregError);
    expect(err.message).toMatch(/TREG_TOKEN/);

    vi.stubGlobal("fetch", vi.fn(async () => json({ detail: "needs your own key" }, 403, { "x-treg-error": "1", "x-treg-error-code": "own_key_required" })));
    await expect(callTregTool({ id: "x", maxCostUsd: 0.01 })).rejects.toMatchObject({ code: "own_key_required", message: expect.stringMatching(/provider key connected in treg/) });
  });

  it("refuses to call without TREG_TOKEN", async () => {
    delete process.env.TREG_TOKEN;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(callTregTool({ id: "x", maxCostUsd: 0.01 })).rejects.toMatchObject({ code: "missing_token" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("trend signal parsers", () => {
  it("parses provider payloads into compact rows", () => {
    expect(parseTrendingSearches(TREND_TERMS)).toEqual([{ term: "ottoman coffee", kind: "1" }, { term: "slow mornings" }]);
    expect(parseTrendingHashtags(TREND_TAGS)).toEqual([
      { hashtag: "ottomancoffee", rank: 1, posts: 12000, views: 500000, topCreator: "historian" },
      { hashtag: "coffeeritual", rank: 2, posts: 3400, views: 90000, topCreator: null },
    ]);
    expect(parseViralSounds(TREND_SOUNDS)).toEqual([{ rank: 1, title: "Coffee House", artist: "Brew Crew", uses: 12000 }]);
    expect(parseSearchVideos(TREND_VIDEOS)).toEqual([
      { title: "Why coffee houses changed Europe #coffee #history", author: "historian", url: "https://www.tiktok.com/@historian/video/123", views: 120000, likes: 5400, hashtags: ["coffee", "history"] },
    ]);
  });

  it("returns empty arrays for unexpected shapes instead of throwing", () => {
    expect(parseTrendingSearches(null)).toEqual([]);
    expect(parseTrendingHashtags({ nope: true })).toEqual([]);
    expect(parseViralSounds({ data: { music_list: "bad" } })).toEqual([]);
    expect(parseSearchVideos({ output: { videos: [{ nothing: 1 }] } })).toEqual([]);
  });

  it("also understands raw aweme and snake_case video shapes", () => {
    const rows = parseSearchVideos({
      data: {
        aweme_list: [
          {
            aweme_id: "7353794005546565000",
            desc: "A short history of coffee #history",
            author: { unique_id: "historian" },
            statistics: { play_count: "4200", digg_count: 120 },
          },
        ],
      },
    });
    expect(rows[0]).toMatchObject({ title: "A short history of coffee #history", author: "historian", views: 4200, likes: 120, url: "https://www.tiktok.com/video/7353794005546565000" });
  });
});

async function failure(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("Expected the promise to reject.");
}

describe("trend research", () => {
  it("collects all four signals, generates grounded ideas, records costs and persists the report", async () => {
    const { calls } = mockNetwork();
    const report = await researchTrends({ query: "ottoman coffee", region: "TR", industry: "food_beverage", includeVideos: true });

    expect(report.query).toBe("ottoman coffee");
    expect(report.region).toBe("TR");
    expect(report.industry).toBe("food_beverage");
    expect(report.sources.searches.items[0].term).toBe("ottoman coffee");
    expect(report.sources.hashtags.items[0]).toMatchObject({ hashtag: "ottomancoffee", posts: 12000, views: 500000 });
    expect(report.sources.sounds.items[0]).toMatchObject({ title: "Coffee House", artist: "Brew Crew" });
    expect(report.sources.videos.items[0]).toMatchObject({ author: "historian", views: 120000 });
    expect(report.ideas).toHaveLength(2);
    expect(report.ideas[0].hashtags).toEqual(["ottomancoffee", "coffeehistory"]);
    expect(report.aiAssisted).toBe(true);
    expect(report.warnings).toEqual([]);
    // 0.001 + 0.0012 + 0.001 + 0.003 treg; (1000 * 0.02 + 800 * 0.1) / 1e6 = 0.0001 LLM
    expect(report.costs.tregUsd).toBeCloseTo(0.0062, 7);
    expect(report.costs.llmUsd).toBeCloseTo(0.0001, 7);
    expect(report.costs.totalUsd).toBeCloseTo(0.0063, 6);
    expect(report.costs.calls).toHaveLength(4);
    expect(report.model).toMatchObject({ provider: "openrouter", providerLabel: "OpenRouter", label: "DeepSeek V4.1 Flash 1214" });

    // Every treg call carried the user's token and an explicit cap; hashtags used TR + industry.
    const tregCalls = calls.filter((c) => c.url.startsWith("https://treg.to/call/"));
    expect(tregCalls).toHaveLength(4);
    for (const c of tregCalls) {
      expect(c.headers["x-treg-token"]).toBe("treg_test_token_1234567890");
      expect(Number(c.headers["x-treg-route-max-cost"])).toBeGreaterThan(0);
    }
    const tagsCall = tregCalls.find((c) => c.url.includes("tiktok.trending_hashtags"))!;
    expect(tagsCall.method).toBe("POST");
    expect(tagsCall.body).toEqual({ region: "TR", period: 7, limit: 3, industry: "food_beverage" });
    const searchCall = tregCalls.find((c) => c.url.includes("treg.tiktok.search.videos"))!;
    expect(searchCall.body).toEqual({ q: "ottoman coffee", limit: 8 });

    // The writing model got the observed signals, not raw payloads, and no treg token anywhere.
    const llmCall = calls.find((c) => c.url.includes("openrouter.ai"))!;
    const llmBody = llmCall.body as { messages: { content: string }[]; response_format?: unknown };
    expect(llmBody.response_format).toBeTruthy();
    expect(llmBody.messages[0].content).toContain("treg.to");
    expect(llmBody.messages[1].content).toContain("ottoman coffee");
    expect(llmBody.messages[1].content).toContain("Coffee House");
    expect(JSON.stringify(report)).not.toContain("treg_test_token");
    expect(JSON.stringify(report)).not.toContain("sk-or-v1-test-key");

    const saved = readLastTrendReport();
    expect(saved?.id).toBe(report.id);
    expect(saved?.ideas).toHaveLength(2);
  });

  it("skips the niche video search when not requested and reports zero cost for it", async () => {
    const { calls } = mockNetwork();
    const report = await researchTrends({ query: "ottoman coffee", region: "TR", industry: "", includeVideos: false });
    expect(calls.filter((c) => c.url.includes("treg.tiktok.search.videos"))).toHaveLength(0);
    expect(report.sources.videos).toMatchObject({ ok: true, items: [], costUsd: 0, skipped: true });
    expect(report.costs.tregUsd).toBeCloseTo(0.0032, 7);
    expect(report.costs.calls).toHaveLength(3);
  });

  it("keeps going when one signal source fails and reports the failure as a warning", async () => {
    mockNetwork({ hashtagsStatus: 500, hashtagsError: "upstream boom" });
    const report = await researchTrends({ query: "ottoman coffee", region: "TR", industry: "", includeVideos: false });
    expect(report.sources.hashtags.ok).toBe(false);
    expect(report.sources.hashtags.error).toMatch(/upstream boom|server problem/i);
    expect(report.sources.searches.ok).toBe(true);
    expect(report.ideas).toHaveLength(2);
    expect(report.warnings.join(" ")).toMatch(/Trending hashtags failed/);
    expect(report.costs.tregUsd).toBeCloseTo(0.002, 7);
  });

  it("recovers ideas when the model's JSON is missing a comma between objects", async () => {
    const missingComma = `{"ideas": [${JSON.stringify(idea())}\n${JSON.stringify(idea({ title: "Second idea", hashtags: ["coffee"] }))}]}`;
    const { calls } = mockNetwork({ llm: () => ({ content: missingComma }) });
    const report = await researchTrends({ query: "ottoman coffee", region: "TR", industry: "", includeVideos: false });
    expect(report.ideas.map((i) => i.title)).toEqual(["Coffee house conspiracy", "Second idea"]);
    expect(report.warnings).toEqual([]);
    // Salvaged locally instead of paying for another model call.
    expect(calls.filter((c) => c.url.includes("openrouter.ai"))).toHaveLength(1);
  });

  it("retries with a larger token budget when the model is cut off mid-JSON", async () => {
    const full = JSON.stringify({ ideas: [idea(), idea({ title: "Second idea", hashtags: ["coffee"] })] });
    const cut = full.slice(0, full.indexOf('"callToAction"'));
    const { calls } = mockNetwork({ llm: (i) => (i === 0 ? { content: cut, finishReason: "length" } : { content: full }) });
    const report = await researchTrends({ query: "ottoman coffee", region: "TR", industry: "", includeVideos: false });
    expect(report.ideas).toHaveLength(2);
    expect(report.warnings).toEqual([]);
    const llmCalls = calls.filter((c) => c.url.includes("openrouter.ai")) as { body: { max_tokens: number } }[];
    expect(llmCalls).toHaveLength(2);
    expect(llmCalls[0].body.max_tokens).toBe(6000);
    expect(llmCalls[1].body.max_tokens).toBe(12000);
  });

  it("keeps complete ideas from a response cut off mid-idea and drops the half-written one", () => {
    const text = `{"ideas": [${JSON.stringify(idea())}, {"title": "Half-written idea", "hook": "This never finished`;
    const out = parseVideoIdeasLoose(text);
    expect(out?.ideas.map((i) => i.title)).toEqual(["Coffee house conspiracy"]);
    expect(parseVideoIdeasLoose("not json at all")).toBeNull();
  });

  it("returns the signals with a warning when idea generation fails", async () => {
    mockNetwork({ omitIdeas: true });
    const report = await researchTrends({ query: "ottoman coffee", region: "TR", industry: "", includeVideos: false });
    expect(report.ideas).toEqual([]);
    expect(report.aiAssisted).toBe(false);
    expect(report.sources.searches.items.length).toBeGreaterThan(0);
    expect(report.warnings.join(" ")).toMatch(/Idea generation failed/);
    expect(report.costs.tregUsd).toBeGreaterThan(0);
    expect(report.costs.llmUsd).toBe(0);
  });

  it("requires both a treg token and a writing model key before spending anything", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    delete process.env.TREG_TOKEN;
    const noTreg = await failure(researchTrends({ query: "coffee", region: "TR", industry: "", includeVideos: false }));
    expect(noTreg).toBeInstanceOf(ApiError);
    expect(noTreg).toMatchObject({ status: 400, code: "missing_key" });
    expect(noTreg.message).toContain("https://go.treg.to/arda");

    process.env.TREG_TOKEN = "treg_test_token_1234567890";
    delete process.env.OPENROUTER_API_KEY;
    const noLlm = await failure(researchTrends({ query: "coffee", region: "TR", industry: "", includeVideos: false }));
    expect(noLlm).toMatchObject({ status: 400, code: "missing_key" });
    expect(noLlm.message).toMatch(/OPENROUTER_API_KEY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails with a clear error when every treg source fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ detail: "not_authenticated" }, 401, { "x-treg-error": "1", "x-treg-error-code": "not_authenticated" })));
    const err = await failure(researchTrends({ query: "coffee", region: "TR", industry: "", includeVideos: false }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 502, code: "treg_failed" });
    expect(err.message).toMatch(/TREG_TOKEN/);
  });
});

describe("report history", () => {
  it("keeps every saved report, newest first, with a compact summary and full detail by id", async () => {
    mockNetwork();
    const first = await researchTrends({ query: "ottoman coffee", region: "TR", industry: "", includeVideos: false });
    mockNetwork();
    const second = await researchTrends({ query: "slow mornings", region: "US", industry: "education", includeVideos: false });

    const list = listTrendReports();
    expect(list.map((r) => r.id).sort()).toEqual([first.id, second.id].sort());
    expect(list[0].createdAt).toBeGreaterThanOrEqual(list[1].createdAt);
    const firstSummary = list.find((r) => r.id === first.id)!;
    const secondSummary = list.find((r) => r.id === second.id)!;
    expect(firstSummary).toMatchObject({ query: "ottoman coffee", region: "TR", industry: "", ideaCount: 2, warningCount: 0, model: "DeepSeek V4.1 Flash 1214" });
    expect(secondSummary).toMatchObject({ query: "slow mornings", region: "US", industry: "education", ideaCount: 2 });
    expect(secondSummary.totalUsd).toBeCloseTo(second.costs.totalUsd, 6);
    expect(readTrendReport(first.id)?.ideas).toHaveLength(2);
    expect(readTrendReport(second.id)?.query).toBe("slow mornings");
    expect(readLastTrendReport()?.id).toBe(second.id);
    expect(readTrendReport("../trends-latest")).toBeNull();
    expect(readTrendReport("does-not-exist")).toBeNull();
  });

  it("deletes one report and promotes the newest remaining report to latest", async () => {
    mockNetwork();
    const first = await researchTrends({ query: "ottoman coffee", region: "TR", industry: "", includeVideos: false });
    mockNetwork();
    const second = await researchTrends({ query: "slow mornings", region: "US", industry: "", includeVideos: false });
    mockNetwork();
    const third = await researchTrends({ query: "coffee rituals", region: "TR", industry: "", includeVideos: false });

    // Deleting an older report leaves the latest alias and the newer reports alone.
    expect(deleteTrendReport(first.id)).toBe(true);
    expect(listTrendReports().map((r) => r.id).sort()).toEqual([second.id, third.id].sort());
    expect(readLastTrendReport()?.id).toBe(third.id);

    // Deleting the latest report promotes the next newest one.
    expect(deleteTrendReport(third.id)).toBe(true);
    expect(readTrendReport(third.id)).toBeNull();
    expect(readLastTrendReport()?.id).toBe(second.id);
    expect(listTrendReports().map((r) => r.id)).toEqual([second.id]);

    // Deleting the last report empties the history; unknown and unsafe ids are refused.
    expect(deleteTrendReport(second.id)).toBe(true);
    expect(listTrendReports()).toEqual([]);
    expect(readLastTrendReport()).toBeNull();
    expect(deleteTrendReport(second.id)).toBe(false);
    expect(deleteTrendReport("../trends-latest")).toBe(false);
  });

  it("treats a pre-history latest report as part of the history and can delete it", async () => {
    mockNetwork();
    const report = await researchTrends({ query: "ottoman coffee", region: "TR", industry: "", includeVideos: false });
    // Simulate a report saved before the history folder existed by removing its history copy.
    const { default: fs } = await import("node:fs");
    const { default: path } = await import("node:path");
    const dir = path.join(process.env.KUMQUAT_DATA_DIR!, "cache", "trends");
    fs.rmSync(dir, { recursive: true, force: true });
    expect(readLastTrendReport()?.id).toBe(report.id);
    expect(listTrendReports().map((r) => r.id)).toEqual([report.id]);
    expect(readTrendReport(report.id)?.query).toBe("ottoman coffee");
    expect(deleteTrendReport(report.id)).toBe(true);
    expect(listTrendReports()).toEqual([]);
    expect(readLastTrendReport()).toBeNull();
  });

  it("clears the saved history", async () => {
    mockNetwork();
    await researchTrends({ query: "ottoman coffee", region: "TR", industry: "", includeVideos: false });
    expect(listTrendReports()).toHaveLength(1);
    clearLastTrendReport();
    expect(listTrendReports()).toEqual([]);
    expect(readLastTrendReport()).toBeNull();
    expect(readTrendReport("trend_any")).toBeNull();
  });
});

describe("TREG_TOKEN key test", () => {
  it("uses the free /auth/me endpoint and reports the team without leaking email", async () => {
    process.env.TREG_TOKEN = "treg_test_token_1234567890";
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://treg.to/auth/me");
      expect((init?.headers as Record<string, string>)["X-Treg-Token"]).toBe("treg_test_token_1234567890");
      return json({ org: "kibele", role: "owner", email: "hidden@example.com" });
    }) as unknown as typeof fetch;
    const good = await testKey("TREG_TOKEN", DEFAULT_SETTINGS, fetchImpl);
    expect(good.ok).toBe(true);
    expect(good.detail).toMatch(/kibele/);
    expect(good.detail).toMatch(/owner/);
    expect(good.detail).not.toContain("hidden@example.com");
    const bad = await testKey("TREG_TOKEN", DEFAULT_SETTINGS, (async () => json({ detail: "not_authenticated" }, 401)) as unknown as typeof fetch);
    expect(bad.ok).toBe(false);
    expect(bad.detail).toMatch(/rejected/);
  });
});
