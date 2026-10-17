import { slugify } from "@/shared/script";

export function shortId(len = 8) {
  return globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, len);
}

export function newId(prefix: string) {
  return `${prefix}_${shortId(10)}`;
}

export function newProjectId(title: string, now = new Date()) {
  const d = now.toISOString().slice(0, 10).replace(/-/g, "");
  return `${d}-${slugify(title, 36)}-${shortId(4)}`;
}
