import type { DB } from "./db";
import { getProject, getSettings, listProviderCalls, listScenes, patchProject } from "./db/repo";
import { estimateCost } from "@/shared/costs";
import type { CostLine, CostSummary } from "@/shared/types";

export function refreshEstimate(projectId: string, db?: DB) {
  const project = getProject(projectId, db);
  if (!project) return null;
  const estimate = estimateCost({ project, scenes: listScenes(projectId, db), settings: getSettings(db) });
  patchProject(projectId, { costs: { ...project.costs, estimate } }, db);
  return estimate;
}

export function addActualCost(projectId: string, line: CostLine, db?: DB) {
  const project = getProject(projectId, db);
  if (!project) return;
  // Repeated calls of the same kind (a re-drafted script, a retried storyboard) add up; they never replace each other.
  const existing = project.costs.actual?.lines ?? [];
  const prior = existing.find((l) => l.id === line.id);
  const merged: CostLine = prior
    ? {
        ...line,
        units: Number((prior.units + line.units).toFixed(4)),
        totalUsd: Number((prior.totalUsd + line.totalUsd).toFixed(6)),
        unitPriceUsd: prior.units + line.units ? Number(((prior.totalUsd + line.totalUsd) / (prior.units + line.units)).toFixed(4)) : line.unitPriceUsd,
        basis: prior.basis === "estimated" || line.basis === "estimated" ? "estimated" : "measured-units",
      }
    : line;
  const lines = [...existing.filter((l) => l.id !== line.id), merged];
  patchProject(projectId, { costs: { ...project.costs, actual: summarize(lines) } }, db);
}

function summarize(lines: CostLine[]): CostSummary {
  const totalUsd = Number(lines.reduce((a, l) => a + l.totalUsd, 0).toFixed(4));
  const allMeasured = lines.length > 0 && lines.every((l) => l.basis === "measured-units");
  return {
    lines,
    totalUsd,
    currency: "USD",
    note: allMeasured
      ? "Billed units reported by providers × the unit prices in Settings."
      : "Provider usage × unit prices from Settings. Some lines are estimates because the provider does not return billed cost.",
  };
}

/** Rebuilds the "actual" summary from persisted provider calls so it survives restarts and retries. */
export function rebuildActualCosts(projectId: string, db?: DB) {
  const project = getProject(projectId, db);
  if (!project) return;
  const calls = listProviderCalls(projectId, db);
  const groups = new Map<string, CostLine>();
  for (const c of calls) {
    if (c.costUsd === 0 && c.provider.startsWith("demo")) continue;
    const key = `${c.provider}:${c.model}`;
    const g = groups.get(key);
    const basis = c.costBasis === "measured-units" ? "measured-units" : "estimated";
    if (g) {
      g.units += c.units;
      g.totalUsd += c.costUsd;
      if (basis === "estimated") g.basis = "estimated";
    } else {
      groups.set(key, {
        id: key,
        label: `${c.provider} · ${c.model}`,
        units: c.units,
        unit: c.unit,
        unitPriceUsd: c.units ? c.costUsd / c.units : 0,
        totalUsd: c.costUsd,
        basis,
      });
    }
  }
  const claude = (project.costs.actual?.lines ?? []).filter((l) => l.id.startsWith("claude"));
  const lines = [...claude, ...[...groups.values()].map((l) => ({ ...l, units: Number(l.units.toFixed(3)), totalUsd: Number(l.totalUsd.toFixed(4)), unitPriceUsd: l.units ? Number((l.totalUsd / l.units).toFixed(5)) : 0 }))];
  patchProject(projectId, { costs: { ...project.costs, actual: summarize(lines) } }, db);
}
