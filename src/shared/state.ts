import { renderHashFor, imageHashFor } from "./render";
import { imageModelFor } from "./image-models";
import { verifyVerbatim } from "./script";
import type {
  AppSettings,
  Job,
  Project,
  ProjectStatus,
  Scene,
  StepMap,
  StepStatus,
} from "./types";

export const STATUS_FLOW: Record<ProjectStatus, ProjectStatus[]> = {
  draft: ["script_ready", "cancelled"],
  script_ready: ["awaiting_script_approval", "draft", "cancelled"],
  awaiting_script_approval: ["storyboard_ready", "script_ready", "draft", "cancelled"],
  storyboard_ready: ["awaiting_generation_approval", "awaiting_script_approval", "script_ready", "draft", "cancelled"],
  awaiting_generation_approval: ["generating_audio", "generating_visuals", "assembling", "rendering", "storyboard_ready", "cancelled"],
  generating_audio: ["generating_visuals", "failed", "cancelled", "paused"],
  generating_visuals: ["assembling", "failed", "cancelled", "paused"],
  assembling: ["rendering", "failed", "cancelled", "paused"],
  rendering: ["validating", "failed", "cancelled", "paused"],
  validating: ["complete", "rendering", "failed", "cancelled"],
  complete: ["storyboard_ready", "awaiting_generation_approval", "generating_audio", "generating_visuals", "assembling", "rendering", "draft"],
  failed: ["awaiting_generation_approval", "storyboard_ready", "generating_audio", "generating_visuals", "assembling", "rendering", "cancelled", "draft"],
  cancelled: ["awaiting_generation_approval", "storyboard_ready", "generating_audio", "generating_visuals", "assembling", "rendering", "draft"],
  paused: ["generating_audio", "generating_visuals", "assembling", "rendering", "cancelled", "failed"],
};

export const RUNNING_STATUSES: ProjectStatus[] = [
  "generating_audio",
  "generating_visuals",
  "assembling",
  "rendering",
  "validating",
];

export function canTransition(from: ProjectStatus, to: ProjectStatus): boolean {
  return from === to || STATUS_FLOW[from].includes(to);
}

export function isRunning(status: ProjectStatus) {
  return RUNNING_STATUSES.includes(status);
}

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  draft: "Draft",
  script_ready: "Script ready",
  awaiting_script_approval: "Awaiting script approval",
  storyboard_ready: "Storyboard ready",
  awaiting_generation_approval: "Awaiting generation approval",
  generating_audio: "Generating audio",
  generating_visuals: "Generating visuals",
  assembling: "Assembling",
  rendering: "Rendering",
  validating: "Validating",
  complete: "Complete",
  failed: "Failed",
  cancelled: "Cancelled",
  paused: "Paused",
};

export function deriveSteps(args: {
  project: Project;
  scenes: Scene[];
  settings: AppSettings;
  activeJob?: Pick<Job, "status" | "step"> | null;
  lastJob?: Pick<Job, "status" | "step"> | null;
}): StepMap {
  const { project, scenes, settings, activeJob, lastJob } = args;
  const running = activeJob?.status === "running" || activeJob?.status === "queued";
  const failedStep = !running && lastJob?.status === "failed" ? lastJob.step : null;
  const result = {} as StepMap;
  const set = (k: keyof StepMap, v: StepStatus) => {
    result[k] = running && activeJob?.step === k ? "running" : failedStep === k ? "failed" : v;
  };

  const approvedScript = !["draft", "script_ready", "awaiting_script_approval"].includes(project.status);
  set("script", approvedScript ? "ready" : "pending");

  if (!scenes.length) {
    set("storyboard", "pending");
  } else {
    const report = verifyVerbatim(project.scriptText, scenes.map((s) => s.text));
    set("storyboard", report.ok || !project.scriptText ? "ready" : "stale");
  }

  if (!project.audio) {
    set("audio", "pending");
  } else if (project.mode === "audio") {
    set("audio", "ready");
  } else {
    set("audio", "ready");
  }

  const anyImage = scenes.some((s) => s.imageAssetId);
  const allReady = scenes.length > 0 && scenes.every((s) => s.imageStatus === "ready" && s.imageAssetId);
  const hashesOk = scenes.every((s) => {
    if (!s.imageAssetId) return false;
    if (s.imageSource === "uploaded") return true;
    return s.imageHash === imageHashFor({ scene: s, project, modelId: imageModelFor(project, settings) });
  });
  set("visuals", !anyImage ? "pending" : allReady && hashesOk ? "ready" : "stale");

  if (!project.render) {
    set("render", "pending");
  } else {
    const wanted = renderHashFor(project, scenes, settings);
    set("render", wanted === project.render.hash ? "ready" : "stale");
  }
  return result;
}

export interface NextAction {
  id:
    | "approve_script"
    | "build_storyboard"
    | "review_generation"
    | "generate"
    | "cancel"
    | "resume"
    | "export"
    | "none";
  label: string;
  hint: string;
  enabled: boolean;
}

export function nextActionFor(project: Project, scenes: Scene[], steps: StepMap): NextAction {
  const s = project.status;
  if (isRunning(s)) return { id: "cancel", label: "Cancel job", hint: "Stops after the current provider call.", enabled: true };
  if (s === "draft" || s === "script_ready" || s === "awaiting_script_approval") {
    return { id: "approve_script", label: "Approve script", hint: "Locks the narration and builds the storyboard.", enabled: project.scriptText.trim().length > 0 };
  }
  if (!scenes.length) return { id: "build_storyboard", label: "Build storyboard", hint: "Segments the script into scenes. Free.", enabled: true };
  if (s === "failed" || s === "cancelled" || s === "paused") {
    return { id: "resume", label: "Resume", hint: "Finished steps are reused; only the failed or missing work runs again.", enabled: true };
  }
  if (s === "awaiting_generation_approval") return { id: "generate", label: "Approve & generate", hint: "Starts paid generation within the spend ceiling.", enabled: true };
  const stale = (["storyboard", "audio", "visuals", "render"] as const).some((k) => steps[k] === "stale" || steps[k] === "pending");
  if (s === "complete" && !stale) return { id: "export", label: "Download MP4", hint: "The rendered video is up to date. Other files are in the Export menu.", enabled: true };
  return { id: "review_generation", label: stale && s === "complete" ? "Review changes" : "Review cost & generate", hint: "Shows the estimated maximum price before anything is spent.", enabled: true };
}
