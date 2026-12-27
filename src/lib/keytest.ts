import { redact } from "./providers/types";
import type { KeyName } from "./envfile";
import type { AppSettings } from "@/shared/types";

export interface KeyTestResult {
  ok: boolean | null;
  detail: string;
}

const timeout = () => AbortSignal.timeout(20_000);

/** Free, read-only checks. Nothing here generates anything or bills anything. */
export async function testKey(name: KeyName, settings: AppSettings, fetchImpl: typeof fetch = fetch): Promise<KeyTestResult> {
  const key = process.env[name]?.trim();
  if (!key) return { ok: false, detail: "No key is set." };
  try {
    if (name === "ANTHROPIC_API_KEY") {
      const model = settings.models.script;
      const res = await fetchImpl(`https://api.anthropic.com/v1/models/${encodeURIComponent(model)}`, { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" }, signal: timeout() });
      if (res.status === 401) return { ok: false, detail: "Anthropic rejected this key (401). Check it was copied completely." };
      if (res.status === 404) return { ok: false, detail: `The key works, but model “${model}” was not found on your account. Change the script model below.` };
      if (res.status === 403) return { ok: false, detail: "The key is valid but not allowed to read models (403). Check the key's permissions." };
      if (!res.ok) return { ok: false, detail: `Anthropic answered ${res.status}. Try again in a moment.` };
      return { ok: true, detail: `Key accepted. Model ${model} is available.` };
    }
    if (name === "OPENROUTER_API_KEY") {
      const res = await fetchImpl("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${key}` }, signal: timeout() });
      if (res.status === 401) return { ok: false, detail: "OpenRouter rejected this key (401). Check it was copied completely." };
      if (!res.ok) return { ok: false, detail: `OpenRouter answered ${res.status}. Try again in a moment.` };
      const body = (await res.json().catch(() => null)) as { data?: { label?: string; limit?: number | null; usage?: number; limit_remaining?: number | null; is_free_tier?: boolean } } | null;
      const info = body?.data;
      const credit = info?.limit == null ? "" : ` Credit used: $${Number(info.usage ?? 0).toFixed(2)} of $${Number(info.limit).toFixed(2)}.`;
      const model = settings.models.openRouterModel;
      return { ok: true, detail: `Key accepted${info?.label ? ` (${info.label})` : ""}.${credit} OpenRouter will use ${model} when OpenRouter is the selected writing provider.` };
    }
    if (name === "TREG_TOKEN") {
      const base = (process.env.TREG_BASE_URL ?? "https://treg.to").replace(/\/+$/, "");
      const res = await fetchImpl(`${base}/auth/me`, { headers: { "X-Treg-Token": key, accept: "application/json" }, signal: timeout() });
      if (res.status === 401 || res.status === 403) return { ok: false, detail: "treg rejected this token. Create a fresh agent token with `treg org agent-new kumquat` and paste it here." };
      if (!res.ok) return { ok: false, detail: `treg answered ${res.status}. Try again in a moment.` };
      const me = (await res.json().catch(() => null)) as { org?: string; role?: string } | null;
      return { ok: true, detail: `treg token accepted${me?.org ? ` (team: ${me.org}${me.role ? `, role: ${me.role}` : ""})` : ""}. Trend research can use your treg balance or provider keys connected in treg.` };
    }
    if (name === "ELEVENLABS_API_KEY") {
      const headers = { "xi-api-key": key };
      const models = await fetchImpl("https://api.elevenlabs.io/v1/models", { headers, signal: timeout() });
      if (models.status === 401) {
        const body = await models.text();
        if (/missing_permissions/i.test(body)) return { ok: null, detail: "The key is valid but restricted: it cannot list models. Narration may still work if it has text-to-speech permission." };
        return { ok: false, detail: "ElevenLabs rejected this key (401). Check it was copied completely." };
      }
      if (!models.ok) return { ok: false, detail: `ElevenLabs answered ${models.status}. Try again in a moment.` };
      const list = (await models.json()) as { model_id: string; can_do_text_to_speech?: boolean }[];
      const want = settings.models.voice;
      const found = list.find((m) => m.model_id === want);
      let plan = "";
      const sub = await fetchImpl("https://api.elevenlabs.io/v1/user/subscription", { headers, signal: timeout() });
      if (sub.ok) {
        const s = (await sub.json()) as { tier?: string; character_count?: number; character_limit?: number };
        if (s.character_limit) plan = ` Plan ${s.tier ?? "?"}: ${s.character_count?.toLocaleString("en-US")} of ${s.character_limit.toLocaleString("en-US")} characters used.`;
      }
      if (!found) return { ok: false, detail: `The key works, but model “${want}” is not on your account. Available voice models: ${list.filter((m) => m.can_do_text_to_speech).map((m) => m.model_id).join(", ")}.${plan}` };
      if (found.can_do_text_to_speech === false) return { ok: false, detail: `Model “${want}” cannot do text to speech.${plan}` };
      return { ok: true, detail: `Key accepted. Model ${want} is available for text to speech.${plan}` };
    }
    if (!/^[A-Za-z0-9._:\-]{16,}$/.test(key)) return { ok: false, detail: "This does not look like a fal.ai key (expected something like id:secret)." };
    return { ok: null, detail: "fal.ai has no free test call, so this key is verified on the first illustration. Keep a low spending ceiling for that first run." };
  } catch (e) {
    return { ok: false, detail: `Could not reach the provider: ${redact(e instanceof Error ? e.message : String(e))}` };
  }
}
