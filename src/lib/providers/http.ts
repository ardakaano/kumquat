import { ProviderError, redact } from "./types";

export function errorFromStatus(provider: string, status: number, body: string): ProviderError {
  const text = redact(body).slice(0, 400);
  const lower = text.toLowerCase();
  if (status === 401 || status === 403) {
    if (/(quota|credit|balance|billing|exhausted|insufficient)/.test(lower)) {
      return new ProviderError(`${provider}: out of credit or quota. ${text}`, provider, "quota", false, status);
    }
    return new ProviderError(`${provider}: authentication failed. Check the API key in .env. ${text}`, provider, "auth", false, status);
  }
  if (status === 402 || /(credit balance|quota_exceeded|insufficient (credit|funds))/.test(lower)) {
    return new ProviderError(`${provider}: out of credit or quota. Top up the account, then resume the job. ${text}`, provider, "quota", false, status);
  }
  if (status === 408 || status === 504) return new ProviderError(`${provider}: request timed out. ${text}`, provider, "timeout", true, status);
  if (status === 429) return new ProviderError(`${provider}: rate limited. ${text}`, provider, "rate_limit", true, status);
  if (status === 422 || status === 400) {
    if (/(safety|policy|nsfw|content|moderation|flagged)/.test(lower)) {
      return new ProviderError(`${provider}: request rejected by the provider's content policy. ${text}`, provider, "content_policy", false, status);
    }
    return new ProviderError(`${provider}: invalid request (${status}). ${text}`, provider, "bad_request", false, status);
  }
  if (status >= 500) return new ProviderError(`${provider}: server error (${status}). ${text}`, provider, "server", true, status);
  return new ProviderError(`${provider}: unexpected response (${status}). ${text}`, provider, "unknown", false, status);
}

export function networkError(provider: string, e: unknown): ProviderError {
  if (e instanceof ProviderError) return e;
  const name = (e as { name?: string })?.name;
  const msg = redact(e instanceof Error ? e.message : String(e));
  if (name === "TimeoutError" || /timed? ?out/i.test(msg)) return new ProviderError(`${provider}: request timed out`, provider, "timeout", true);
  if (name === "AbortError") return new ProviderError(`${provider}: request aborted`, provider, "unknown", false);
  return new ProviderError(`${provider}: network error: ${msg}`, provider, "network", true);
}

export function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const t = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, t]) : t;
}
