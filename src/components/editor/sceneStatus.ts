import type { BundleScene } from "@/components/common/types";

export type Tone = "ok" | "warn" | "bad" | "busy" | "muted";

export function sceneBadge(s: BundleScene, needsImage: boolean): { label: string; tone: Tone } {
  if (s.imageStatus === "generating") return { label: "Generating", tone: "busy" };
  if (s.imageStatus === "failed") return { label: "Failed", tone: "bad" };
  if (!s.imageAssetId) return { label: "No image", tone: "muted" };
  if (needsImage) return { label: "Stale", tone: "warn" };
  return { label: s.imageSource === "uploaded" ? "Uploaded" : s.imageSource === "demo" ? "Demo art" : "Ready", tone: "ok" };
}

export const TONE_CLASS: Record<Tone, string> = {
  ok: "border-success/30 bg-success/10 text-success",
  warn: "border-warning/40 bg-warning/10 text-warning",
  bad: "border-destructive/40 bg-destructive/10 text-destructive",
  busy: "border-primary/50 bg-primary/15 text-lilac",
  muted: "border-border bg-muted text-muted-foreground",
};
