import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { isHttpUrl, isProviderKeyEnvName } from "@/shared/llm-models";
import { redact } from "@/lib/providers/types";

const Body = z.object({
  baseUrl: z.string().max(300),
  /** Optional env var with the saved key (only Kumquat-managed provider keys are accepted). */
  envName: z.string().max(100).optional(),
});

interface ModelList {
  data?: { id?: unknown }[];
  models?: { id?: unknown; name?: unknown }[];
}

/**
 * Lists models from an OpenAI-compatible server (`GET <baseUrl>/models`) for the "Discover models" button
 * on local and custom providers. Read-only and free; sends the saved key only when it belongs to a
 * Kumquat-managed provider env var.
 */
export const POST = handle(async (req) => {
  const { baseUrl, envName } = await body(req, Body);
  if (!isHttpUrl(baseUrl)) return json({ ok: false, models: [], detail: "Enter a full http:// or https:// base URL." });

  const base = baseUrl.trim().replace(/\/+$/, "");
  let candidates = [`${base}/models`];
  try {
    const u = new URL(base);
    if (u.pathname === "/" || u.pathname === "") candidates = [`${base}/v1/models`, `${base}/models`];
  } catch {
    /* isHttpUrl already checked */
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (envName) {
    if (!isProviderKeyEnvName(envName)) return json({ ok: false, models: [], detail: "Unknown provider key name." });
    const key = process.env[envName]?.trim();
    if (key) headers.Authorization = `Bearer ${key}`;
  }

  let lastStatus = 0;
  for (const url of candidates) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
      lastStatus = res.status;
      if (res.status === 401 || res.status === 403) {
        return json({ ok: false, models: [], detail: `The server rejected the saved API key (${res.status}). Update the key below, then try again.` });
      }
      if (!res.ok) continue;
      const data = (await res.json().catch(() => null)) as ModelList | null;
      const fromData = (Array.isArray(data?.data) ? data.data : []).map((m) => (typeof m.id === "string" ? m.id : ""));
      const fromModels = (Array.isArray(data?.models) ? data.models : []).map((m) => (typeof m.id === "string" ? m.id : typeof m.name === "string" ? m.name : ""));
      const ids = [...fromData, ...fromModels].filter(Boolean);
      const models = [...new Set(ids)].sort((a, b) => a.localeCompare(b)).slice(0, 300);
      return json({
        ok: true,
        models,
        baseUrl: url.slice(0, -"/models".length),
        detail: models.length ? `Connected. ${models.length} model${models.length === 1 ? "" : "s"} found.` : "Connected, but the server listed no models.",
      });
    } catch (e) {
      const msg = redact(e instanceof Error ? e.message : String(e));
      return json({ ok: false, models: [], detail: `Could not reach ${url}: ${msg}. Is the server running and the base URL correct?` });
    }
  }
  return json({
    ok: false,
    models: [],
    detail: lastStatus ? `The server answered ${lastStatus}. Check that the base URL is the OpenAI-compatible one (usually ends with /v1).` : "The server did not answer. Is it running and the base URL correct?",
  });
});
