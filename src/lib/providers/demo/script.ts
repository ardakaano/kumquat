import { getPreset } from "@/shared/styles";
import { countWords, extractiveDraft } from "@/shared/script";
import type { DirectScenesRequest, DraftRequest, DraftResult, RewriteRequest, SceneDirection, ScriptProvider } from "../types";

export function localDirections(req: Pick<DirectScenesRequest, "scenes" | "styleId">): SceneDirection[] {
  const preset = getPreset(req.styleId);
  return req.scenes.map((s, i) => {
    const text = s.text.replace(/\[[^\]]+\]/g, " ").replace(/\s+/g, " ").trim();
    const gist = text.length > 150 ? `${text.slice(0, 150).replace(/\s+\S*$/, "")}…` : text;
    return {
      index: s.index,
      visualPrompt: `Editorial illustration expressing: "${gist}". One clear central subject, symbolic rather than literal, calm empty space at the bottom.`,
      motion: preset.motionDefaults[i % preset.motionDefaults.length],
      transition: i === 0 ? "cut" : preset.transition.kind,
    };
  });
}

/** AI-free fallback used in DEMO mode and whenever no Anthropic key is configured. */
export class LocalScriptProvider implements ScriptProvider {
  readonly id = "local";
  readonly model = "local-heuristics";

  async directScenes(req: DirectScenesRequest) {
    return { directions: localDirections(req), usage: {} };
  }

  async draft(req: DraftRequest): Promise<DraftResult> {
    const source = req.sourceText ?? "";
    const script = extractiveDraft(source, req.language, req.targetWords);
    return {
      title: (req.topic ?? source.split(/\n/)[0] ?? "Untitled").slice(0, 80),
      script,
      claims: [],
      summary: script.split(/(?<=[.!?])\s+/).slice(0, 2).join(" "),
      usage: {},
    };
  }

  async rewrite(req: RewriteRequest) {
    if (req.mode === "fit" && req.targetWords) {
      const words = countWords(req.script);
      if (words <= req.targetWords) return { script: req.script, usage: {} };
      return { script: extractiveDraft(req.script, req.language, req.targetWords), usage: {} };
    }
    return { script: req.script, usage: {} };
  }
}
