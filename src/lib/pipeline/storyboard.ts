import { getDb, tx, type DB } from "../db";
import {
  getProject,
  getSettings,
  listScenes,
  patchProject,
  touchProject,
  type NewScene,
} from "../db/repo";
import { newId } from "../ids";
import { withLock } from "../locks";
import { getScriptProvider } from "../providers/registry";
import { localDirections } from "../providers/demo/script";
import { redact, type SceneDirection } from "../providers/types";
import { addActualCost, refreshEstimate } from "../costs";
import { normalizeScript, segmentScript, verifyVerbatim, wpmFor } from "@/shared/script";
import { activeScriptModel, scriptTokenCostUsd } from "@/shared/llm-models";
import { getPreset } from "@/shared/styles";
import { MOTIONS, TRANSITIONS, type Motion, type Scene, type Transition } from "@/shared/types";

export interface StoryboardResult {
  scenes: Scene[];
  directedBy: string;
  warnings: string[];
  reused: number;
  created: number;
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
const asMotion = (m: string | undefined, fallback: Motion): Motion => ((MOTIONS as readonly string[]).includes(m ?? "") ? (m as Motion) : fallback);
const asTransition = (t: string | undefined, fallback: Transition): Transition => ((TRANSITIONS as readonly string[]).includes(t ?? "") ? (t as Transition) : fallback);

/**
 * Segments the approved script into scenes. Scenes whose text is unchanged keep their id, visual
 * direction and generated image, so editing a script never throws away finished art.
 */
export function buildStoryboard(projectId: string, opts: { db?: DB; signal?: AbortSignal } = {}): Promise<StoryboardResult> {
  // One build per project at a time: a second click waits, then finds every scene already in place and reuses it.
  return withLock(`storyboard:${projectId}`, () => buildStoryboardNow(projectId, opts));
}

async function buildStoryboardNow(projectId: string, opts: { db?: DB; signal?: AbortSignal }): Promise<StoryboardResult> {
  const db = opts.db ?? getDb();
  const project = getProject(projectId, db);
  if (!project) throw new Error("Project not found");
  const settings = getSettings(db);
  const text = normalizeScript(project.scriptText);
  if (!text) throw new Error("The script is empty. Add narration before building a storyboard.");

  const wpm = wpmFor(project.language, { tr: settings.speaking.wpmTr, en: settings.speaking.wpmEn });
  const drafts = segmentScript(text, { language: project.language, wpm });
  if (!drafts.length) throw new Error("Could not segment the script into scenes.");
  // Prove the split is lossless before touching the database, so a refusal never leaves half-written scenes.
  const proof = verifyVerbatim(text, drafts.map((d) => d.text));
  if (!proof.ok) throw new Error(`Storyboard would change the spoken text (first difference at word ${proof.firstMismatch?.index}). Nothing was saved.`);

  const existing = listScenes(projectId, db);
  const pool = [...existing];
  const plan = drafts.map((draft) => {
    const key = collapse(draft.text);
    const at = pool.findIndex((s) => collapse(s.text) === key);
    return { draft, existing: at >= 0 ? pool.splice(at, 1)[0] : null };
  });

  const warnings: string[] = [];
  const preset = getPreset(project.style);
  const toDirect = plan.map((p, i) => ({ p, i })).filter(({ p }) => !p.existing);
  let directions = new Map<number, SceneDirection>();
  let directedBy = "reused";

  if (toDirect.length) {
    const scenesForDirector = toDirect.map(({ p, i }) => ({ index: i, text: p.draft.text }));
    const provider = getScriptProvider({ demo: project.demo, settings });
    const scriptModel = activeScriptModel(settings);
    directedBy = provider.id;
    try {
      const res = await provider.directScenes({
        script: text,
        scenes: scenesForDirector,
        language: project.language,
        styleId: project.style,
        title: project.title,
        characterNotes: project.options.styleBible.characterNotes,
        signal: opts.signal,
      });
      directions = new Map(res.directions.map((d) => [d.index, d]));
      if (res.usage.inputTokens || res.usage.outputTokens) {
        const usd = scriptTokenCostUsd(res.usage, settings);
        const label = scriptModel.provider === "openrouter" ? `${scriptModel.label} (OpenRouter)` : provider.model;
        addActualCost(projectId, {
          id: "claude-storyboard",
          label: `Storyboard direction · ${label}`,
          units: Number((((res.usage.inputTokens ?? 0) + (res.usage.outputTokens ?? 0)) / 1e6).toFixed(4)),
          unit: "Mtok",
          unitPriceUsd: usd,
          totalUsd: usd,
          basis: "measured-units",
        }, db);
      }
    } catch (e) {
      warnings.push(`${scriptModel.providerLabel} direction failed (${redact(e instanceof Error ? e.message : String(e)).slice(0, 160)}). Used local direction instead.`);
      directedBy = "local-fallback";
      directions = new Map(localDirections({ scenes: scenesForDirector, styleId: project.style }).map((d) => [d.index, d]));
    }
  }

  const now = Date.now();
  let created = 0;
  tx(db, () => {
    for (const s of pool) db.prepare("DELETE FROM scenes WHERE id = ?").run(s.id);
    // Park indexes to avoid collisions while reordering.
    db.prepare("UPDATE scenes SET idx = idx + 100000 WHERE project_id = ?").run(projectId);
    plan.forEach((p, i) => {
      if (p.existing) {
        db.prepare("UPDATE scenes SET idx = ?, text = ?, updated_at = ? WHERE id = ?").run(i, p.draft.text, now, p.existing.id);
        return;
      }
      created++;
      const d = directions.get(i);
      const scene: NewScene = {
        text: p.draft.text,
        durationMs: Math.max(1500, p.draft.estMs),
        visualPrompt: d?.visualPrompt ?? localDirections({ scenes: [{ index: i, text: p.draft.text }], styleId: project.style })[0].visualPrompt,
        motion: asMotion(d?.motion, preset.motionDefaults[i % preset.motionDefaults.length]),
        transition: i === 0 ? "cut" : asTransition(d?.transition, preset.transition.kind),
      };
      db.prepare(
        `INSERT INTO scenes (id,project_id,idx,text,duration_ms,visual_prompt,transition,motion,style_override,notes,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(newId("scn"), projectId, i, scene.text, Math.round(scene.durationMs), scene.visualPrompt ?? "", scene.transition ?? "crossfade", scene.motion ?? "zoom-in", null, "", now);
    });
  });
  touchProject(projectId, db);

  const scenes = listScenes(projectId, db);
  const report = verifyVerbatim(text, scenes.map((s) => s.text));
  if (!report.ok) {
    throw new Error(`Storyboard would change the spoken text (first difference at word ${report.firstMismatch?.index}). Nothing was saved to the script.`);
  }

  const scriptUnchanged = normalizeScript(project.scriptText) === project.scriptText;
  patchProject(projectId, { status: "storyboard_ready", error: null, ...(scriptUnchanged ? {} : { scriptText: text }) }, db);
  refreshEstimate(projectId, db);
  return { scenes, directedBy, warnings, reused: plan.length - created, created };
}
