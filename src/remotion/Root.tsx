import React from "react";
import { Composition } from "remotion";
import { Frameflow } from "./Frameflow";
import type { RenderProps } from "../shared/render";

const defaults: RenderProps = {
  width: 1080,
  height: 1920,
  fps: 30,
  durationInFrames: 90,
  styleId: "sketchy-halftone",
  scenes: [],
  words: [],
  captions: { treatment: null, visible: true },
  hookTitle: null,
  narrationUrl: null,
  musicUrl: null,
  musicVolume: 0.14,
  baseUrl: "",
  safeArea: false,
  demoBadge: false,
};

export const RemotionRoot: React.FC = () => (
  <Composition
    id="Frameflow"
    component={Frameflow as unknown as React.FC<Record<string, unknown>>}
    durationInFrames={defaults.durationInFrames}
    fps={defaults.fps}
    width={defaults.width}
    height={defaults.height}
    defaultProps={defaults as unknown as Record<string, unknown>}
    calculateMetadata={({ props }) => {
      const p = props as unknown as RenderProps;
      return { durationInFrames: Math.max(1, p.durationInFrames), fps: p.fps, width: p.width, height: p.height };
    }}
  />
);
