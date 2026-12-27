"use client";

import { useMemo } from "react";
import { useApi } from "@/components/common/api";
import { STYLE_PRESETS, registerStyles, type StylePreset } from "@/shared/styles";
import { STYLE_IDS } from "@/shared/types";

export interface StyleUsage {
  projects: number;
  titles: string[];
  projectsWithSceneOverrides: number;
  isDefault: boolean;
}

export type StyleRow = StylePreset & { usage?: StyleUsage };

const BUILT_IN: StyleRow[] = STYLE_IDS.map((id) => STYLE_PRESETS[id]);

/** Every style (built-in first, then the user's). Registers the user's styles so `getPreset` resolves them here. */
export function useStyles() {
  const { data, loading, error, refresh } = useApi<{ styles: StyleRow[]; ai: { available: boolean; estimateUsd: number; provider?: string } }>("/api/styles");
  const styles = useMemo(() => {
    const list = data?.styles ?? BUILT_IN;
    registerStyles(list);
    return list;
  }, [data]);
  return { styles, custom: styles.filter((s) => s.custom), ai: data?.ai, loading: loading && !data, error, refresh };
}
