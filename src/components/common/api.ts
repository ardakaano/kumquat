"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export class ApiFailure extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(url: string, init: Omit<RequestInit, "body"> & { json?: unknown; form?: FormData } = {}): Promise<T> {
  const { json, form, ...rest } = init;
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { "content-type": "application/json", ...(rest.headers ?? {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : form,
  });
  let data: unknown = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const d = data as { error?: string; code?: string } | null;
    throw new ApiFailure(d?.error ?? `Request failed (${res.status})`, res.status, d?.code);
  }
  return data as T;
}

export function useApi<T>(url: string | null, opts: { interval?: number | ((d: T | undefined) => number) } = {}) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [loading, setLoading] = useState(Boolean(url));
  const dataRef = useRef<T | undefined>(undefined);
  const intervalRef = useRef(opts.interval);
  useEffect(() => {
    intervalRef.current = opts.interval;
  });

  const refresh = useCallback(async () => {
    if (!url) return;
    try {
      const next = await api<T>(url);
      dataRef.current = next;
      setData(next);
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setLoading(true);
    const loop = async () => {
      if (!alive) return;
      if (!document.hidden) await refresh();
      const iv = typeof intervalRef.current === "function" ? intervalRef.current(dataRef.current) : intervalRef.current;
      if (alive && iv && iv > 0) timer = setTimeout(loop, iv);
    };
    void loop();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [url, refresh]);

  return { data, error, loading, refresh, setData };
}

export const mediaUrl = (projectId: string, assetId: string | null | undefined) =>
  assetId ? `/api/projects/${projectId}/media/${assetId}` : null;
