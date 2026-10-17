import type { getBundle } from "@/lib/projects";

export type Bundle = ReturnType<typeof getBundle>;
export type BundleScene = Bundle["scenes"][number];
export type BundleAsset = Bundle["assets"][number];
