/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Live check of acceptance test F against the running app (needs `npm run dev`):
 * cancel a real render mid-flight, then resume and confirm finished steps were reused.
 */
import { SAMPLE_SCRIPTS } from "../src/shared/samples";

const base = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function call<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(base + path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${json.error}`);
  return json;
}
async function waitFor<T>(label: string, fn: () => Promise<T | null>, timeoutMs = 600_000): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const v = await fn();
    if (v) return v;
    await sleep(1000);
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function main() {
  const s = SAMPLE_SCRIPTS[0];
  const created = await call("/api/projects", "POST", { mode: "script", title: "cancel-resume check", language: "en", style: s.style, format: "9:16", targetSeconds: 45, demo: true, scriptText: s.script, options: { languageConfirmed: true, voiceConfirmed: true, voiceId: "demo:Samantha" } });
  const id = created.project.id as string;
  try {
    await call(`/api/projects/${id}/actions`, "POST", { action: "approve_script" });
    const start = await call(`/api/projects/${id}/actions`, "POST", { action: "generate" });
    console.log("job 1 started", start.jobId);
    const midRender = await waitFor("render in progress", async () => {
      const b = await call(`/api/projects/${id}`);
      return b.activeJob?.step === "render" && b.activeJob.progress > 0.2 ? b : null;
    });
    console.log(`cancelling at render ${(midRender.activeJob.progress * 100).toFixed(0)}%`);
    await call(`/api/projects/${id}/actions`, "POST", { action: "cancel" });
    const cancelled = await waitFor("cancelled", async () => {
      const b = await call(`/api/projects/${id}`);
      return b.project.status === "cancelled" && !b.activeJob ? b : null;
    }, 90_000);
    const imgs = cancelled.scenes.filter((x: any) => x.imageStatus === "ready").length;
    console.log(`cancelled. project=${cancelled.project.status}; scenes with finished art=${imgs}/${cancelled.scenes.length}; narration kept=${Boolean(cancelled.project.audio)}; render=${cancelled.project.render ? "exists" : "none"}`);
    if (!cancelled.project.audio || imgs !== cancelled.scenes.length) throw new Error("finished work was not kept");
    const callsBefore = cancelled.project.costs;

    const resumed = await call(`/api/projects/${id}/actions`, "POST", { action: "resume" });
    console.log("job 2 (resume) started", resumed.jobId);
    const done = await waitFor("complete", async () => {
      const b = await call(`/api/projects/${id}`);
      return b.project.status === "complete" && !b.activeJob ? b : null;
    });
    const steps = Object.fromEntries(done.jobSteps.map((x: any) => [x.name, `${x.status}${x.detail ? ` (${x.detail})` : ""}`]));
    console.log("resume steps:", JSON.stringify(steps, null, 2));
    const ok = steps.audio?.startsWith("skipped") && steps.visuals?.startsWith("skipped") && steps.render?.startsWith("done") && done.project.render.validation.ok;
    console.log(ok ? "PASS: resumed without redoing audio or art; video validated" : "FAIL");
    void callsBefore;
    process.exitCode = ok ? 0 : 1;
  } finally {
    await call(`/api/projects/${id}`, "DELETE").catch(() => undefined);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
