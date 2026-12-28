import { z } from "zod";
import { STYLE_IDS } from "./types";

/** Markets supported by the TikTok trending-hashtag source. */
export const TREND_REGIONS = ["TR", "US", "GB", "DE", "FR", "ES", "IT", "BR", "MX", "JP", "KR", "SA", "AE", "ID", "CA", "AU"] as const;
export type TrendRegion = (typeof TREND_REGIONS)[number];

export const TREND_REGION_LABELS: Record<TrendRegion, string> = {
  TR: "Türkiye",
  US: "United States",
  GB: "United Kingdom",
  DE: "Germany",
  FR: "France",
  ES: "Spain",
  IT: "Italy",
  BR: "Brazil",
  MX: "Mexico",
  JP: "Japan",
  KR: "South Korea",
  SA: "Saudi Arabia",
  AE: "United Arab Emirates",
  ID: "Indonesia",
  CA: "Canada",
  AU: "Australia",
};

/** Industry boards offered by the trending-hashtag source. Empty string means all industries. */
export const TREND_INDUSTRIES = [
  "",
  "apparel_accessories",
  "baby_kids_maternity",
  "beauty_personal_care",
  "education",
  "food_beverage",
  "games",
  "health",
  "home_improvement",
  "household_products",
  "news_entertainment",
  "pets",
  "sports_outdoor",
  "tech_electronics",
  "travel",
  "vehicle_transportation",
] as const;
export type TrendIndustry = (typeof TREND_INDUSTRIES)[number];

export const TREND_INDUSTRY_LABELS: Record<TrendIndustry, string> = {
  "": "All industries",
  apparel_accessories: "Apparel & accessories",
  baby_kids_maternity: "Baby, kids & maternity",
  beauty_personal_care: "Beauty & personal care",
  education: "Education",
  food_beverage: "Food & beverage",
  games: "Games",
  health: "Health",
  home_improvement: "Home improvement",
  household_products: "Household products",
  news_entertainment: "News & entertainment",
  pets: "Pets",
  sports_outdoor: "Sports & outdoor",
  tech_electronics: "Tech & electronics",
  travel: "Travel",
  vehicle_transportation: "Vehicle & transportation",
};

/** List prices of the fixed-cost treg calls used by one research run (USD). */
export const TREND_REPORT_ESTIMATE = {
  searchesUsd: 0.001,
  hashtagsUsd: 0.0012,
  soundsUsd: 0.001,
  /** Upper bound for the optional niche-video search; it is priced per hit and capped by us. */
  videosMaxUsd: 0.02,
} as const;

export interface TrendSearchTerm {
  term: string;
  kind?: string;
}

export interface TrendHashtag {
  hashtag: string;
  rank: number;
  posts: number | null;
  views: number | null;
  topCreator: string | null;
}

export interface TrendSound {
  rank: number;
  title: string;
  artist: string | null;
  uses: number | null;
}

export interface TrendVideo {
  title: string;
  author: string | null;
  url: string | null;
  views: number | null;
  likes: number | null;
  hashtags: string[];
}

export interface TrendSource<T> {
  ok: boolean;
  items: T[];
  error?: string;
  costUsd: number;
  /** True when the user chose not to run this source (it cost nothing). */
  skipped?: boolean;
}

export interface TrendCostCall {
  tool: string;
  label: string;
  costUsd: number;
  ok: boolean;
  error?: string;
}

export const VideoIdeaSchema = z.object({
  title: z.string().min(3).max(120).describe("Working video title in the project language."),
  hook: z.string().min(5).max(300).describe("The first 2-3 seconds: a spoken or on-screen hook that earns attention without clickbait lies."),
  topic: z.string().min(3).max(200).describe("A concise topic prompt ready for Kumquat's Topic to Video."),
  angle: z.string().min(5).max(300).describe("The specific point of view or question that makes this video different."),
  audience: z.string().min(2).max(160).describe("Who this is for."),
  whyNow: z.string().min(5).max(400).describe("Why this idea fits the observed trend signals right now. Cite the signals by name."),
  format: z.string().min(3).max(120).describe("Length and shape, e.g. '35-45s vertical listicle' or '60s explainer'."),
  styleId: z.enum(STYLE_IDS).describe("The built-in Kumquat visual style that fits best."),
  styleNote: z.string().max(240).describe("One sentence on how to use the style for this idea."),
  captionNote: z.string().max(240).describe("One sentence on caption treatment (font, emphasis, placement)."),
  outline: z.array(z.string().min(2).max(240)).min(3).max(7).describe("Ordered beats: hook, 3-5 content beats, close."),
  hashtags: z.array(z.string().min(2).max(40)).max(8).describe("Hashtags to use or test, without the leading #."),
  sound: z.string().max(160).nullable().describe("A trending sound or audio mood from the signals, or null if music does not matter."),
  callToAction: z.string().min(3).max(200).describe("The closing line or action."),
});
export type VideoIdea = z.infer<typeof VideoIdeaSchema>;

export const VideoIdeasResponseSchema = z.object({
  ideas: z.array(VideoIdeaSchema).min(1).max(8),
});

export interface TrendReport {
  id: string;
  createdAt: number;
  query: string;
  region: TrendRegion;
  industry: TrendIndustry;
  language: "tr" | "en";
  sources: {
    searches: TrendSource<TrendSearchTerm>;
    hashtags: TrendSource<TrendHashtag>;
    sounds: TrendSource<TrendSound>;
    videos: TrendSource<TrendVideo>;
  };
  ideas: VideoIdea[];
  warnings: string[];
  costs: {
    tregUsd: number;
    llmUsd: number;
    totalUsd: number;
    calls: TrendCostCall[];
  };
  model: { provider: string; providerLabel: string; label: string };
  aiAssisted: boolean;
}

/** Compact row for the saved-report history list. */
export interface TrendReportSummary {
  id: string;
  createdAt: number;
  query: string;
  region: TrendRegion;
  industry: TrendIndustry;
  language: "tr" | "en";
  ideaCount: number;
  warningCount: number;
  totalUsd: number;
  model: string;
}

/** Compact signal summary handed to the writing model (no raw provider payloads, no private data). */
export interface TrendSignalSummary {
  query: string;
  region: string;
  industry: string;
  language: "tr" | "en";
  searches: string[];
  hashtags: { hashtag: string; posts: number | null; views: number | null; topCreator: string | null }[];
  sounds: { title: string; artist: string | null; uses: number | null }[];
  videos: { title: string; author: string | null; views: number | null; likes: number | null }[];
}

export function trendSignalSummary(report: Pick<TrendReport, "query" | "region" | "industry" | "language" | "sources">, limit = 12): TrendSignalSummary {
  return {
    query: report.query,
    region: TREND_REGION_LABELS[report.region] ?? report.region,
    industry: TREND_INDUSTRY_LABELS[report.industry] ?? report.industry,
    language: report.language,
    searches: report.sources.searches.items.slice(0, limit).map((s) => s.term),
    hashtags: report.sources.hashtags.items.slice(0, 6).map((h) => ({ hashtag: h.hashtag, posts: h.posts, views: h.views, topCreator: h.topCreator })),
    sounds: report.sources.sounds.items.slice(0, 8).map((s) => ({ title: s.title, artist: s.artist, uses: s.uses })),
    videos: report.sources.videos.items.slice(0, 8).map((v) => ({ title: v.title, author: v.author, views: v.views, likes: v.likes })),
  };
}

export function trendDataEstimateUsd(includeVideos: boolean): number {
  return TREND_REPORT_ESTIMATE.searchesUsd + TREND_REPORT_ESTIMATE.hashtagsUsd + TREND_REPORT_ESTIMATE.soundsUsd + (includeVideos ? TREND_REPORT_ESTIMATE.videosMaxUsd : 0);
}

export function formatUsdPrecise(usd: number): string {
  if (usd === 0) return "$0";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}
