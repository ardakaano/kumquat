import fs from "node:fs";
import path from "node:path";
import { ApiError } from "./errors";
import { getSettings } from "./db/repo";
import { newId } from "./ids";
import { CACHE_DIR, ensureDir } from "./paths";
import { getScriptProvider, hasScriptKey } from "./providers/registry";
import { redact } from "./providers/types";
import { callTregTool, TregError, tregConfigured, TREG_AFFILIATE_URL } from "./treg";
import { activeScriptModel, scriptTokenCostUsd, writingProviderHint } from "@/shared/llm-models";
import {
  trendSignalSummary,
  type TrendCostCall,
  type TrendHashtag,
  type TrendIndustry,
  type TrendRegion,
  type TrendReport,
  type TrendReportSummary,
  type TrendSearchTerm,
  type TrendSound,
  type TrendSource,
  type TrendVideo,
  type VideoIdea,
} from "@/shared/trends";

type Rec = Record<string, unknown>;

function rec(v: unknown): Rec | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null;
}

function str(v: unknown): string | null {
  if (typeof v === "string") {
    const s = v.replace(/\s+/g, " ").trim();
    return s || null;
  }
  if (typeof v === "number") return String(v);
  return null;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v);
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/,/g, ""));
    if (Number.isFinite(n)) return Math.round(n);
  }
  return null;
}

function httpUrl(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function roundUsd(n: number, digits = 6): number {
  return Number(n.toFixed(digits));
}

/* ------------------------------ parsing ------------------------------ */

export function parseTrendingSearches(data: unknown): TrendSearchTerm[] {
  const root = rec(data);
  const inner = rec(root?.data) ?? root;
  const raw = inner?.trending_search_words ?? inner?.trendingSearchWords ?? inner?.items;
  if (!Array.isArray(raw)) return [];
  const out: TrendSearchTerm[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const term = typeof item === "string" ? str(item) : str(rec(item)?.trendingSearchWord ?? rec(item)?.word ?? rec(item)?.term ?? rec(item)?.name);
    if (!term) continue;
    const key = term.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = rec(item)?.trendingSearchWordType ?? rec(item)?.type ?? rec(item)?.kind;
    out.push({ term, ...(kind !== undefined && kind !== null ? { kind: String(kind) } : {}) });
    if (out.length >= 20) break;
  }
  return out;
}

export function parseTrendingHashtags(data: unknown): TrendHashtag[] {
  const root = rec(data);
  const output = rec(root?.output) ?? root;
  const inner = rec(output?.data) ?? output;
  const raw = inner?.items ?? output?.items ?? root?.items;
  if (!Array.isArray(raw)) return [];
  const out: TrendHashtag[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = rec(raw[i]);
    if (!item) continue;
    const tag = str(item.hashtag ?? item.name ?? item.challengeName ?? item.title)?.replace(/^#+/, "");
    if (!tag) continue;
    const creators = Array.isArray(item.topCreators) ? item.topCreators : [];
    const first = rec(creators[0]);
    const topCreator = str(first?.handle ?? first?.nickname ?? first?.username ?? item.topCreator);
    out.push({
      hashtag: tag,
      rank: num(item.rank) ?? i + 1,
      posts: num(item.posts ?? item.postCount ?? item.videoCount),
      views: num(item.views ?? item.viewCount),
      topCreator,
    });
    if (out.length >= 10) break;
  }
  return out.sort((a, b) => a.rank - b.rank);
}

export function parseViralSounds(data: unknown): TrendSound[] {
  const root = rec(data);
  const inner = rec(root?.data) ?? rec(rec(root?.output)?.data) ?? rec(root?.output) ?? root;
  const raw = inner?.music_list ?? inner?.sounds ?? inner?.items;
  if (!Array.isArray(raw)) return [];
  const out: TrendSound[] = [];
  for (const item of raw) {
    const r = rec(item);
    if (!r) continue;
    const info = rec(r.music_info) ?? rec(r.music) ?? r;
    const title = str(info.title ?? info.music_name ?? info.name ?? r.title ?? r.name);
    if (!title) continue;
    const rawArtist = info.author ?? info.artist ?? info.artists ?? info.author_name ?? info.singer;
    const artist = Array.isArray(rawArtist) ? str(rec(rawArtist[0])?.name ?? rec(rawArtist[0])?.artist_name ?? rawArtist[0]) : str(rec(rawArtist)?.name ?? rawArtist);
    out.push({ rank: out.length + 1, title, artist, uses: num(info.user_count ?? info.video_count ?? info.use_count ?? r.user_count ?? r.uses) });
    if (out.length >= 10) break;
  }
  return out;
}

function extractHashtags(text: string, row: Rec): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    const s = str(v)?.replace(/^#+/, "");
    if (s && !/\s/.test(s) && !out.includes(s)) out.push(s);
  };
  const raw = row.hashtags ?? row.challenges ?? row.challenge_list;
  if (Array.isArray(raw)) {
    for (const h of raw) {
      if (typeof h === "string") add(h);
      else {
        const r = rec(h);
        add(r?.hashtag_name ?? r?.hashtagName ?? r?.name ?? r?.title);
      }
    }
  }
  for (const m of text.matchAll(/#([\p{L}\p{N}_]+)/gu)) add(m[1]);
  return out.slice(0, 8);
}

function authorFrom(row: Rec): string | null {
  const a = row.author ?? row.creator ?? row.user;
  if (typeof a === "string") return str(a);
  const ar = rec(a);
  return str(ar?.nickname ?? ar?.unique_id ?? ar?.username ?? ar?.handle ?? ar?.name ?? row.author_name ?? row.authorName ?? row.nickname ?? row.username ?? row.handle ?? row.creator_name);
}

export function parseSearchVideos(data: unknown): TrendVideo[] {
  const root = rec(data);
  const output = rec(root?.output) ?? rec(root?.data) ?? root;
  let raw: unknown = output?.videos ?? output?.items ?? output?.results ?? output?.aweme_list ?? output?.data;
  if (!Array.isArray(raw) && Array.isArray(output)) raw = output;
  if (!Array.isArray(raw)) return [];
  const out: TrendVideo[] = [];
  for (const item of raw) {
    const r = rec(item);
    if (!r) continue;
    const aweme = rec(r.aweme_info) ?? rec(r.awemeInfo) ?? r;
    const title = str(
      aweme.description ?? aweme.desc ?? aweme.title ?? aweme.caption ?? aweme.text ?? aweme.content ?? r.description ?? r.desc ?? r.title ?? r.caption ?? r.text,
    );
    if (!title) continue;
    const stats = rec(aweme.statistics ?? aweme.stats ?? r.statistics ?? r.stats) ?? aweme;
    const author = authorFrom(aweme) ?? authorFrom(r);
    const direct = httpUrl(aweme.share_url ?? aweme.url ?? aweme.web_url ?? aweme.link ?? r.share_url ?? r.url ?? r.web_url ?? r.link);
    const id = str(aweme.aweme_id ?? aweme.id ?? r.aweme_id ?? r.post_id ?? r.id);
    const url = direct ?? (id && /^\d+$/.test(id) ? `https://www.tiktok.com/video/${id}` : null);
    out.push({
      title: title.slice(0, 220),
      author,
      url,
      views: num(stats.play_count ?? stats.playCount ?? stats.plays ?? stats.views ?? stats.view_count ?? r.play_count ?? r.plays ?? r.views),
      likes: num(stats.digg_count ?? stats.diggCount ?? stats.likes ?? stats.like_count ?? r.likes),
      hashtags: extractHashtags(title, aweme),
    });
    if (out.length >= 8) break;
  }
  return out;
}

/* ------------------------------ service ------------------------------ */

interface SourceResult<T> {
  source: TrendSource<T>;
  call: TrendCostCall;
}

async function runSource<T>(tool: string, label: string, call: () => Promise<{ data: unknown; costUsd: number }>, parse: (data: unknown) => T[]): Promise<SourceResult<T>> {
  try {
    const res = await call();
    const costUsd = roundUsd(res.costUsd);
    return { source: { ok: true, items: parse(res.data), costUsd }, call: { tool, label, costUsd, ok: true } };
  } catch (e) {
    const err = e instanceof TregError ? e : null;
    const costUsd = roundUsd((err?.costMicro ?? 0) / 1e6);
    const message = redact(e instanceof Error ? e.message : String(e));
    return { source: { ok: false, items: [], error: message, costUsd }, call: { tool, label, costUsd, ok: false, error: message } };
  }
}

export interface ResearchTrendsInput {
  query: string;
  region: TrendRegion;
  industry: TrendIndustry;
  includeVideos: boolean;
  language?: "tr" | "en";
  signal?: AbortSignal;
}

const TOOLS = {
  searches: "tikhub.tiktok-web-fetch-trending-searchwords",
  hashtags: "anyapi.tiktok.trending_hashtags",
  sounds: "tikhub.tiktok-app-v3-fetch-music-chart-list",
  videos: "treg.tiktok.search.videos",
} as const;

/**
 * Fetches TikTok trend signals through the user's own treg token, then asks the selected writing model
 * to turn them into concrete video ideas. Every signal source has its own cost cap; a failed source
 * becomes a warning and the rest still run. LLM failure still returns the collected signals.
 */
export async function researchTrends(input: ResearchTrendsInput): Promise<TrendReport> {
  const query = input.query.trim();
  if (query.length < 2) throw new ApiError(400, "Enter a niche or topic to research (at least 2 characters).", "invalid");
  const settings = getSettings();
  const model = activeScriptModel(settings);
  if (!tregConfigured()) {
    throw new ApiError(
      400,
      `Trend Radar needs your own treg.to token. Add TREG_TOKEN in Settings → API keys. New to treg? ${TREG_AFFILIATE_URL}`,
      "missing_key",
    );
  }
  if (!hasScriptKey(settings)) {
    throw new ApiError(
      400,
      model.keyRequired
        ? `Trend ideas need a writing model key: ${model.keyName} for ${model.providerLabel}. Add it in Settings first.`
        : `Trend ideas need a ready writing provider. ${writingProviderHint(model)}`,
      "missing_key",
    );
  }
  const provider = getScriptProvider({ demo: false, settings, requireReal: true });
  if (!provider.suggestTrendIdeas) {
    throw new ApiError(400, `${model.providerLabel} cannot suggest trend ideas.`, "missing_key");
  }

  const language = input.language ?? settings.defaults.language;
  const opts = { signal: input.signal };
  const task = (fn: () => Promise<{ data: unknown; costUsd: number }>) => fn();

  const [searchesR, hashtagsR, soundsR, videosR] = await Promise.all([
    runSource<TrendSearchTerm>(TOOLS.searches, "Daily trending searches", () => task(() => callTregTool({ id: TOOLS.searches, method: "GET", maxCostUsd: 0.01, signal: opts.signal })), parseTrendingSearches),
    runSource<TrendHashtag>(TOOLS.hashtags, "Trending hashtags", () => task(() => callTregTool({ id: TOOLS.hashtags, method: "POST", body: { region: input.region, period: 7, limit: 3, ...(input.industry ? { industry: input.industry } : {}) }, maxCostUsd: 0.02, timeoutMs: 40_000, signal: opts.signal })), parseTrendingHashtags),
    runSource<TrendSound>(TOOLS.sounds, "Viral sounds chart", () => task(() => callTregTool({ id: TOOLS.sounds, method: "GET", query: { scene: 1, cursor: 0, count: 8 }, maxCostUsd: 0.01, signal: opts.signal })), parseViralSounds),
    input.includeVideos
      ? runSource<TrendVideo>(TOOLS.videos, `Niche video search (“${query.slice(0, 60)}”)`, () => task(() => callTregTool({ id: TOOLS.videos, method: "POST", body: { q: query, limit: 8 }, maxCostUsd: 0.02, timeoutMs: 50_000, signal: opts.signal })), parseSearchVideos)
      : Promise.resolve<SourceResult<TrendVideo>>({ source: { ok: true, items: [], costUsd: 0, skipped: true }, call: { tool: TOOLS.videos, label: "Niche video search", costUsd: 0, ok: true } }),
  ]);

  const results = [searchesR, hashtagsR, soundsR, videosR];
  const calls: TrendCostCall[] = results.map((r) => r.call).filter((c) => c.tool !== TOOLS.videos || input.includeVideos);
  const warnings: string[] = [];
  for (const r of results) {
    if (!r.source.ok && r.source.error) warnings.push(`${r.call.label} failed: ${r.source.error}`);
  }
  const attempted = [searchesR, hashtagsR, soundsR, ...(input.includeVideos ? [videosR] : [])];
  if (attempted.every((r) => !r.source.ok)) {
    const first = attempted.find((r) => !r.source.ok)!;
    throw new ApiError(502, first.source.error ?? "treg could not complete any trend lookup.", "treg_failed");
  }
  if (input.includeVideos && videosR.source.ok && videosR.source.items.length === 0) warnings.push("The niche video search returned no usable rows; ideas rely on the other signals.");

  const tregUsd = roundUsd(results.reduce((a, r) => a + r.source.costUsd, 0));
  const base: TrendReport = {
    id: newId("trend"),
    createdAt: Date.now(),
    query,
    region: input.region,
    industry: input.industry,
    language,
    sources: { searches: searchesR.source, hashtags: hashtagsR.source, sounds: soundsR.source, videos: videosR.source },
    ideas: [],
    warnings,
    costs: { tregUsd, llmUsd: 0, totalUsd: tregUsd, calls },
    model: { provider: model.provider, providerLabel: model.providerLabel, label: model.label },
    aiAssisted: false,
  };

  let ideas: VideoIdea[] = [];
  let llmUsd = 0;
  try {
    const res = await provider.suggestTrendIdeas({ language, signals: trendSignalSummary(base), count: 5, signal: input.signal });
    ideas = res.ideas.map((idea) => ({
      ...idea,
      title: idea.title.trim(),
      hook: idea.hook.trim(),
      topic: idea.topic.trim(),
      angle: idea.angle.trim(),
      audience: idea.audience.trim(),
      whyNow: idea.whyNow.trim(),
      format: idea.format.trim(),
      styleNote: idea.styleNote.trim(),
      captionNote: idea.captionNote.trim(),
      callToAction: idea.callToAction.trim(),
      sound: idea.sound?.trim() || null,
      outline: idea.outline.map((s) => s.trim()).filter(Boolean),
      hashtags: [...new Set(idea.hashtags.map((h) => h.replace(/^#+/, "").trim()).filter(Boolean))].slice(0, 8),
    }));
    llmUsd = roundUsd(scriptTokenCostUsd(res.usage, settings), 4);
  } catch (e) {
    warnings.push(`Idea generation failed: ${redact(e instanceof Error ? e.message : String(e))}`);
  }

  const report: TrendReport = {
    ...base,
    ideas,
    warnings,
    costs: { tregUsd, llmUsd, totalUsd: roundUsd(tregUsd + llmUsd), calls },
    aiAssisted: ideas.length > 0,
  };
  saveLastTrendReport(report);
  return report;
}

/* ------------------------------ persistence ------------------------------ */

const LAST_REPORT_PATH = path.join(CACHE_DIR, "trends-latest.json");
const REPORTS_DIR = path.join(CACHE_DIR, "trends");
const MAX_SAVED_REPORTS = 30;

function isTrendReport(raw: unknown): raw is TrendReport {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as Partial<TrendReport>;
  return (
    typeof r.id === "string" &&
    typeof r.query === "string" &&
    typeof r.createdAt === "number" &&
    typeof r.region === "string" &&
    typeof r.industry === "string" &&
    typeof r.language === "string" &&
    !!r.sources &&
    typeof r.sources === "object" &&
    !!r.costs &&
    typeof r.costs === "object" &&
    !!r.model &&
    typeof r.model === "object" &&
    Array.isArray(r.ideas) &&
    Array.isArray(r.warnings)
  );
}

function writeJsonAtomic(file: string, value: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

function reportFile(id: string): string | null {
  return /^[A-Za-z0-9_-]{1,80}$/.test(id) ? path.join(REPORTS_DIR, `${id}.json`) : null;
}

function pruneReports() {
  try {
    const files = fs
      .readdirSync(REPORTS_DIR)
      .filter((f) => f.endsWith(".json"))
      .map((f) => ({ file: f, mtime: fs.statSync(path.join(REPORTS_DIR, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const { file } of files.slice(MAX_SAVED_REPORTS)) fs.rmSync(path.join(REPORTS_DIR, file), { force: true });
  } catch {
    /* pruning is best effort */
  }
}

/** Save a report: updates the latest-report alias and adds it to the local report history. */
export function saveLastTrendReport(report: TrendReport) {
  ensureDir(CACHE_DIR);
  writeJsonAtomic(LAST_REPORT_PATH, report);
  ensureDir(REPORTS_DIR);
  const file = reportFile(report.id);
  if (file) {
    writeJsonAtomic(file, report);
    pruneReports();
  }
}

export function readLastTrendReport(): TrendReport | null {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(LAST_REPORT_PATH, "utf8"));
    return isTrendReport(raw) ? raw : null;
  } catch {
    return null;
  }
}

function summarizeReport(raw: TrendReport): TrendReportSummary {
  return {
    id: raw.id,
    createdAt: raw.createdAt,
    query: raw.query,
    region: raw.region,
    industry: raw.industry,
    language: raw.language,
    ideaCount: raw.ideas.length,
    warningCount: raw.warnings.length,
    totalUsd: raw.costs.totalUsd ?? 0,
    model: raw.model.label ?? raw.model.providerLabel ?? "",
  };
}

function historyReports(): TrendReport[] {
  const out: TrendReport[] = [];
  try {
    for (const name of fs.readdirSync(REPORTS_DIR)) {
      if (!name.endsWith(".json")) continue;
      try {
        const raw: unknown = JSON.parse(fs.readFileSync(path.join(REPORTS_DIR, name), "utf8"));
        if (isTrendReport(raw)) out.push(raw);
      } catch {
        /* skip a corrupt or half-written file */
      }
    }
  } catch {
    /* no history folder yet */
  }
  return out.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
}

/** Saved reports, newest first. Only summary fields are returned. */
export function listTrendReports(): TrendReportSummary[] {
  const out = historyReports().map(summarizeReport);
  // Reports saved before the history folder existed still live in trends-latest.json.
  const latest = readLastTrendReport();
  if (latest && !out.some((r) => r.id === latest.id)) out.push(summarizeReport(latest));
  return out.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
}

/** Remove one report from the local history; promotes the next newest report to latest. */
export function deleteTrendReport(id: string): boolean {
  const file = reportFile(id);
  if (!file) return false;
  let removed = false;
  if (fs.existsSync(file)) {
    fs.rmSync(file, { force: true });
    removed = true;
  }
  if (readLastTrendReport()?.id === id) {
    removed = true;
    const remaining = historyReports();
    if (remaining.length) writeJsonAtomic(LAST_REPORT_PATH, remaining[0]);
    else fs.rmSync(LAST_REPORT_PATH, { force: true });
  }
  return removed;
}

/** A single saved report by id, or null when it is missing or the id is not a plain report id. */
export function readTrendReport(id: string): TrendReport | null {
  const file = reportFile(id);
  if (!file) return null;
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (isTrendReport(raw)) return raw;
  } catch {
    /* fall back to the latest-report alias below */
  }
  const latest = readLastTrendReport();
  return latest?.id === id ? latest : null;
}

export function clearLastTrendReport() {
  fs.rmSync(LAST_REPORT_PATH, { force: true });
  fs.rmSync(REPORTS_DIR, { recursive: true, force: true });
}
