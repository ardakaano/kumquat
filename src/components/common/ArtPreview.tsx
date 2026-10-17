"use client";

import { useMemo } from "react";
import { renderDemoArtSvg } from "@/shared/demo-art";
import type { StylePreset } from "@/shared/styles";
import type { StyleId } from "@/shared/types";

export function ArtPreview({ style, preset, seed, prompt, width = 270, height = 480, className }: { style: StyleId; preset?: StylePreset; seed: number; prompt: string; width?: number; height?: number; className?: string }) {
  const src = useMemo(() => {
    const svg = renderDemoArtSvg({ style, preset, seed, prompt, width, height, label: "PREVIEW" });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [style, preset, seed, prompt, width, height]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" width={width} height={height} className={className} loading="lazy" />;
}
