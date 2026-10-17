import { handle, json } from "@/lib/api";
import { keyPresent } from "@/lib/providers/types";
import { IMAGE_MODEL_PRESETS, perImageUsd } from "@/shared/image-models";

const MP = (1152 * 2048) / 1e6;
let cache: { at: number; prices: Map<string, number> } | null = null;

/** Live prices come from fal's own pricing endpoint (a free read). Falls back to the built-in list. */
async function livePrices(): Promise<Map<string, number>> {
  if (cache && Date.now() - cache.at < 3600_000) return cache.prices;
  const prices = new Map<string, number>();
  if (keyPresent("FAL_KEY")) {
    try {
      const q = IMAGE_MODEL_PRESETS.map((m) => `endpoint_id=${encodeURIComponent(m.id)}`).join("&");
      const res = await fetch(`https://api.fal.ai/v1/models/pricing?${q}`, { headers: { Authorization: `Key ${process.env.FAL_KEY}` }, signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const body = (await res.json()) as { prices?: { endpoint_id: string; unit_price: number }[] };
        for (const p of body.prices ?? []) prices.set(p.endpoint_id, p.unit_price);
      }
    } catch {
      /* use static prices */
    }
  }
  cache = { at: Date.now(), prices };
  return prices;
}

export const GET = handle(async () => {
  const live = await livePrices();
  return json({
    models: IMAGE_MODEL_PRESETS.map((m) => {
      const lp = m.unit === "usage" ? null : live.get(m.id) ?? null;
      return { ...m, livePrice: lp, live: lp !== null, perImageUsd: perImageUsd(m, MP, lp) };
    }),
    megapixels: Number(MP.toFixed(2)),
  });
});
