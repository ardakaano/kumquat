import { handle, json } from "@/lib/api";
import { getSettings } from "@/lib/db/repo";
import { hasScriptKey } from "@/lib/providers/registry";
import { readLastTrendReport } from "@/lib/trends";
import { TREG_AFFILIATE_URL, tregConfigured } from "@/lib/treg";
import { activeScriptModel } from "@/shared/llm-models";
import {
  TREND_INDUSTRIES,
  TREND_INDUSTRY_LABELS,
  TREND_REGIONS,
  TREND_REGION_LABELS,
  TREND_REPORT_ESTIMATE,
  trendDataEstimateUsd,
} from "@/shared/trends";

/** Everything the Trend Radar page needs before a run: key readiness, choices, caps and the last report. */
export const GET = handle(async () => {
  const settings = getSettings();
  const model = activeScriptModel(settings);
  return json({
    treg: { configured: tregConfigured(), affiliateUrl: TREG_AFFILIATE_URL },
    llm: { ready: hasScriptKey(settings), provider: model.providerLabel, model: model.label, keyName: model.keyName },
    defaults: settings.defaults,
    regions: TREND_REGIONS.map((value) => ({ value, label: TREND_REGION_LABELS[value] })),
    industries: TREND_INDUSTRIES.map((value) => ({ value, label: TREND_INDUSTRY_LABELS[value] })),
    estimate: TREND_REPORT_ESTIMATE,
    estimates: { withVideosUsd: trendDataEstimateUsd(true), withoutVideosUsd: trendDataEstimateUsd(false) },
    lastReport: readLastTrendReport(),
  });
});
