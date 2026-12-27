import { keyPresent, redact } from "./providers/types";
import { withTimeout } from "./providers/http";

/** Where someone without a treg account can sign up. This is the maintainer's affiliate link. */
export const TREG_AFFILIATE_URL = "https://go.treg.to/arda";
export const TREG_TOKEN_NAME = "TREG_TOKEN" as const;
const DEFAULT_BASE = "https://treg.to";

export function tregConfigured(): boolean {
  return keyPresent(TREG_TOKEN_NAME);
}

export class TregError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string | null = null,
    public readonly costMicro = 0,
  ) {
    super(message);
    this.name = "TregError";
  }
}

export interface TregCallOptions {
  /** Catalog tool id, e.g. "anyapi.tiktok.trending_hashtags". */
  id: string;
  method?: "GET" | "POST";
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  /** Hard ceiling for this call in USD, sent as X-Treg-Route-Max-Cost. */
  maxCostUsd: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface TregCallResult {
  data: unknown;
  costMicro: number;
  costUsd: number;
  callId: string | null;
}

function detailFromBody(parsed: unknown, text: string): string {
  if (parsed && typeof parsed === "object") {
    const p = parsed as Record<string, unknown>;
    if (typeof p.detail === "string") return p.detail;
    if (typeof p.message === "string") return p.message;
    if (p.error && typeof p.error === "object" && typeof (p.error as { message?: unknown }).message === "string") return (p.error as { message: string }).message;
  }
  return text;
}

function friendlyTregError(status: number, code: string | null, detail: string): string {
  const lower = detail.toLowerCase();
  if (status === 401 || code === "not_authenticated") return "treg rejected the token. Check TREG_TOKEN in Settings → API keys.";
  if (status === 402 || code === "insufficient_balance") {
    if (lower.includes("route_max_cost") || code === "route_max_cost") return "The trend call would cost more than the safety cap. Raise the cap or try again later.";
    return "Your treg balance is empty. Top up at treg.to or connect your own TikTok data provider key in treg.";
  }
  if (code === "own_key_required") return "This treg tool needs your own provider key connected in treg (treg connections connect).";
  if (status === 429) return "treg is rate limiting this team for a moment. Wait a bit and try again.";
  if (status === 400 || status === 422) return `treg refused the request: ${detail}`;
  if (status >= 500) return `treg had a server problem (HTTP ${status}). Try again shortly.`;
  return detail || `treg request failed (HTTP ${status}).`;
}

/**
 * Call a treg.to catalog tool over its HTTP API. The caller's own treg token is sent as X-Treg-Token;
 * upstream provider credentials never reach Kumquat. Actual spend is read from X-Treg-Cost-Micro.
 */
export async function callTregTool(opts: TregCallOptions): Promise<TregCallResult> {
  const token = process.env[TREG_TOKEN_NAME]?.trim();
  if (!token) throw new TregError("TREG_TOKEN is not set. Add your own treg.to token in Settings → API keys.", 401, "missing_token");

  const base = (process.env.TREG_BASE_URL ?? DEFAULT_BASE).replace(/\/+$/, "");
  const method = opts.method ?? "POST";
  const url = new URL(`${base}/call/${encodeURIComponent(opts.id)}`);
  if (method === "GET" && opts.query) {
    for (const [k, v] of Object.entries(opts.query)) if (v !== undefined) url.searchParams.set(k, String(v));
  }
  const headers: Record<string, string> = {
    "X-Treg-Token": token,
    "X-Treg-Route-Max-Cost": String(opts.maxCostUsd),
    accept: "application/json",
  };
  if (method === "POST") headers["content-type"] = "application/json";

  let res: Response;
  try {
    const fetchImpl = opts.fetchImpl ?? fetch;
    res = await fetchImpl(url, {
      method,
      headers,
      ...(method === "POST" ? { body: JSON.stringify(opts.body ?? {}) } : {}),
      signal: withTimeout(opts.signal, opts.timeoutMs ?? 30_000),
    });
  } catch (e) {
    const name = (e as { name?: string })?.name;
    const message = name === "TimeoutError" ? "treg did not answer in time." : `Could not reach treg.to: ${redact(e instanceof Error ? e.message : String(e))}`;
    throw new TregError(message, 0, "network");
  }

  const costMicro = Number(res.headers.get("x-treg-cost-micro") ?? 0) || 0;
  const callId = res.headers.get("x-treg-call-id");
  const text = await res.text().catch(() => "");
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON error page or empty body */
  }

  if (!res.ok) {
    const headerCode = res.headers.get("x-treg-error-code");
    const parsedCode = parsed && typeof parsed === "object" ? ((parsed as { code?: unknown; error_code?: unknown }).code ?? (parsed as { error_code?: unknown }).error_code) : undefined;
    const code = headerCode ?? (typeof parsedCode === "string" ? parsedCode : null);
    const detail = redact(detailFromBody(parsed, text)).replace(/\s+/g, " ").trim().slice(0, 400);
    throw new TregError(friendlyTregError(res.status, code, detail), res.status, code, costMicro);
  }

  return { data: parsed, costMicro, costUsd: costMicro / 1e6, callId };
}

