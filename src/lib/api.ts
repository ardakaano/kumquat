import { z } from "zod";
import { ApiError } from "./projects";
import { isLocalHost } from "./http/serveFile";
import { redact } from "./providers/types";

export function json(data: unknown, init?: number | ResponseInit) {
  const o: ResponseInit = typeof init === "number" ? { status: init } : init ?? {};
  return Response.json(data, { ...o, headers: { "cache-control": "no-store", ...(o.headers ?? {}) } });
}

/** Local-only guard: blocks DNS-rebinding style requests where the Host header is not loopback. */
export function assertLocal(req: Request) {
  const host = req.headers.get("host") ?? new URL(req.url).host;
  if (!isLocalHost(host)) throw new ApiError(403, "Frameflow only answers on localhost.");
  // Block other websites from driving this local API through the user's browser.
  const origin = req.headers.get("origin");
  if (origin && origin !== "null" && !isLocalHost(new URL(origin).host)) throw new ApiError(403, "Cross-site requests are not allowed.");
  if (req.headers.get("sec-fetch-site") === "cross-site") throw new ApiError(403, "Cross-site requests are not allowed.");
}

export function handle<A extends unknown[]>(fn: (req: Request, ...args: A) => Promise<Response> | Response) {
  return async (req: Request, ...args: A): Promise<Response> => {
    try {
      assertLocal(req);
      return await fn(req, ...args);
    } catch (e) {
      if (e instanceof ApiError) return json({ error: e.message, code: e.code }, e.status);
      if (e instanceof z.ZodError) {
        return json({ error: e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "), code: "invalid" }, 400);
      }
      const message = redact(e instanceof Error ? e.message : String(e));
      console.error("[api]", message);
      return json({ error: message, code: "internal" }, 500);
    }
  };
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let data: unknown;
  try {
    data = await req.json();
  } catch {
    throw new ApiError(400, "Request body must be JSON.", "invalid");
  }
  return schema.parse(data);
}

export type Ctx<P extends Record<string, string>> = { params: Promise<P> };
