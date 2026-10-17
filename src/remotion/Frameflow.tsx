import React, { useEffect, useMemo, useState } from "react";
import {
  AbsoluteFill,
  Easing,
  Html5Audio,
  Img,
  Sequence,
  continueRender,
  delayRender,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { groupPhrases, type Phrase } from "../shared/captions";
import { musicVolumeAt, type RenderProps, type RenderScene } from "../shared/render";
import { applyCase, getPreset, registerStyles, textCaseOf, type CaptionTreatment } from "../shared/styles";
import { captionBoxCss, captionTextCss } from "../shared/caption-css";
import { fontOf } from "../shared/fonts";
import { SANS, loadFonts } from "./fonts";

const ease = Easing.bezier(0.45, 0.05, 0.3, 1);

function useFonts(baseUrl: string) {
  const [handle] = useState(() => delayRender("Loading Frameflow fonts"));
  useEffect(() => {
    let alive = true;
    loadFonts(baseUrl)
      .catch(() => undefined)
      .finally(() => {
        if (alive) continueRender(handle);
      });
    return () => {
      alive = false;
    };
  }, [baseUrl, handle]);
}

function motionTransform(scene: RenderScene, progress: number, intensity: number, seedPhase: number) {
  const p = ease(Math.min(1, Math.max(0, progress)));
  const k = intensity;
  const lerp = (a: number, b: number) => a + (b - a) * p;
  switch (scene.motion) {
    case "zoom-in":
      return { scale: lerp(1.07, 1.07 + 0.12 * k), x: lerp(0, -1.2 * k), y: lerp(0, -1 * k) };
    case "zoom-out":
      return { scale: lerp(1.07 + 0.12 * k, 1.07), x: lerp(1 * k, 0), y: lerp(0.8 * k, 0) };
    case "pan-left":
      return { scale: 1.14, x: lerp(3.4 * k, -3.4 * k), y: lerp(0.6, -0.4) };
    case "pan-right":
      return { scale: 1.14, x: lerp(-3.4 * k, 3.4 * k), y: lerp(-0.4, 0.6) };
    case "pan-up":
      return { scale: 1.13, x: lerp(0.5, -0.5), y: lerp(3.2 * k, -3.2 * k) };
    case "pan-down":
      return { scale: 1.13, x: lerp(-0.5, 0.5), y: lerp(-3.2 * k, 3.2 * k) };
    default:
      return {
        scale: 1.1 + 0.02 * Math.sin(p * Math.PI),
        x: Math.sin(p * Math.PI * 2 + seedPhase) * 1.6 * k,
        y: Math.cos(p * Math.PI * 2 + seedPhase) * 1.2 * k,
      };
  }
}

const Placeholder: React.FC<{ scene: RenderScene; paper: string; ink: string }> = ({ scene, paper, ink }) => (
  <AbsoluteFill style={{ background: paper, alignItems: "center", justifyContent: "center", color: ink, fontFamily: SANS }}>
    <div style={{ fontSize: 44, letterSpacing: 6, opacity: 0.35 }}>SCENE {String(scene.index + 1).padStart(2, "0")}</div>
    <div style={{ fontSize: 26, opacity: 0.35, marginTop: 14 }}>No image generated yet</div>
  </AbsoluteFill>
);

const SceneLayer: React.FC<{ scene: RenderScene; props: RenderProps }> = ({ scene, props }) => {
  const frame = useCurrentFrame();
  const preset = getPreset(scene.styleId);
  const local = frame; // inside <Sequence>, frame starts at 0 at the sequence's `from`
  const lead = scene.transitionFrames;
  const sceneFrame = local - lead;
  const progress = scene.durationFrames > 0 ? sceneFrame / scene.durationFrames : 0;
  const m = motionTransform(scene, progress, preset.motionIntensity, scene.seed % 7);

  let opacity = 1;
  let translate = "translate3d(0,0,0)";
  let clip: string | undefined;
  if (lead > 0 && sceneFrame < 0) {
    const t = ease(interpolate(local, [0, lead], [0, 1], { extrapolateRight: "clamp" }));
    if (scene.transition === "crossfade") opacity = t;
    else if (scene.transition === "slide") translate = props.width > props.height ? `translate3d(${(1 - t) * 100}%,0,0)` : `translate3d(0,${(1 - t) * 100}%,0)`;
    else if (scene.transition === "wipe") clip = `inset(0 ${(1 - t) * 100}% 0 0)`;
  }
  const drift = preset.texture.registrationDriftPx;

  return (
    <AbsoluteFill style={{ opacity, transform: translate, clipPath: clip, overflow: "hidden", background: preset.palette.paper }}>
      {scene.imageUrl ? (
        <AbsoluteFill style={{ transform: `translate3d(${m.x}%, ${m.y}%, 0) scale(${m.scale})`, transformOrigin: "50% 45%", willChange: "transform" }}>
          <Img src={scene.imageUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </AbsoluteFill>
      ) : (
        <Placeholder scene={scene} paper={preset.palette.paper} ink={preset.palette.ink} />
      )}
      {drift > 0 && scene.imageUrl ? (
        <AbsoluteFill style={{ transform: `translate3d(${Math.sin(progress * 3) * drift}px, ${Math.cos(progress * 2.4) * drift * 0.6}px, 0) scale(${m.scale})`, mixBlendMode: "multiply", opacity: 0.1 }}>
          <Img src={scene.imageUrl} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "saturate(1.6)" }} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

const Grain: React.FC<{ props: RenderProps }> = ({ props }) => {
  const frame = useCurrentFrame();
  const preset = getPreset(props.styleId);
  const g = preset.texture.grain * (props.grainScale ?? 1);
  if (g <= 0) return null;
  return (
    <AbsoluteFill
      style={{
        backgroundImage: `url(${props.baseUrl}/textures/grain.png)`,
        backgroundSize: "512px 512px",
        backgroundPosition: `${(Math.floor(frame / 3) * 97) % 512}px ${(Math.floor(frame / 3) * 53) % 512}px`,
        opacity: 0.1 + g * 0.2,
        pointerEvents: "none",
      }}
    />
  );
};

const DipLayer: React.FC<{ props: RenderProps }> = ({ props }) => {
  const frame = useCurrentFrame();
  let opacity = 0;
  for (const s of props.scenes) {
    if (s.index === 0 || s.transition !== "dip") continue;
    const f = Math.max(2, getPreset(s.styleId).transition.frames);
    opacity = Math.max(opacity, interpolate(frame, [s.startFrame - f, s.startFrame, s.startFrame + f], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  }
  if (opacity <= 0) return null;
  return <AbsoluteFill style={{ background: getPreset(props.styleId).palette.paper, opacity }} />;
};

function captionBase(props: RenderProps, t: CaptionTreatment) {
  const base = Math.min(props.width, props.height);
  const size = base * t.sizeRatio * (t.style === "word" ? 1.35 : t.style === "classic" ? 0.92 : 1);
  const portrait = props.height >= props.width;
  const bottom = portrait ? props.height * (t.position === "center-low" ? 0.3 : 0.2) : props.height * 0.1;
  return { size, bottom, maxWidth: props.width * (portrait ? 0.84 : 0.7) };
}

const hexToRgba = (hex: string, a: number) => {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

const CaptionLayer: React.FC<{ props: RenderProps }> = ({ props }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = props.captions.treatment;
  const classic = t?.style === "classic";
  const phrases = useMemo<Phrase[]>(
    () => (classic ? groupPhrases(props.words, { maxWords: 8, maxChars: 44, holdMs: 250 }) : groupPhrases(props.words)),
    [props.words, classic],
  );
  if (!t || !props.captions.visible || !phrases.length) return null;
  const ms = (frame / fps) * 1000;
  const idx = phrases.findIndex((p) => ms >= p.startMs && ms < p.endMs);
  if (idx < 0) return null;
  const phrase = phrases[idx];
  const { size, bottom, maxWidth } = captionBase(props, t);
  const enter = interpolate(ms, [phrase.startMs, phrase.startMs + 140], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const activeIdx = (() => {
    let a = 0;
    phrase.words.forEach((w, i) => {
      if (ms >= w.startMs) a = i;
    });
    return a;
  })();

  const common = captionTextCss(t, size) as React.CSSProperties;
  const textCase = textCaseOf(t);
  const cased = (s: string) => applyCase(s, textCase, props.language ?? "en");

  if (t.style === "word") {
    const w = phrase.words[activeIdx];
    const pop = interpolate(ms, [w.startMs, w.startMs + 110], [0.88, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.back(1.6)) });
    return (
      <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: bottom }}>
        <div style={{ ...common, ...(captionBoxCss(t, size, "word") as React.CSSProperties), transform: `scale(${pop})`, maxWidth }}>
          <span>{cased(w.text.replace(/[.,;:!?…]+$/, ""))}</span>
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: bottom }}>
      <div
        style={{
          ...common,
          ...(captionBoxCss(t, size, "phrase") as React.CSSProperties),
          maxWidth,
          opacity: enter,
          transform: `translateY(${(1 - enter) * size * 0.25}px)`,
          textWrap: "balance",
        }}
      >
        {phrase.words.map((w, i) => (
          <span key={i} style={{ color: !classic && i === activeIdx ? t.highlight : t.color, opacity: classic || i <= activeIdx ? 1 : 0.7 }}>
            {cased(w.text)}
            {i < phrase.words.length - 1 ? " " : ""}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const HookTitle: React.FC<{ props: RenderProps }> = ({ props }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!props.hookTitle) return null;
  const preset = getPreset(props.styleId);
  const total = fps * 2.4;
  if (frame > total) return null;
  const opacity = interpolate(frame, [0, 8, total - 10, total], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const rise = interpolate(frame, [0, 14], [18, 0], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const base = Math.min(props.width, props.height);
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "flex-start", padding: `${props.height * 0.12}px ${props.width * 0.08}px` }}>
      <div
        style={{
          fontFamily: props.captions.treatment ? fontOf(props.captions.treatment.font).stack : SANS,
          fontWeight: 700,
          letterSpacing: "-0.03em",
          fontSize: base * 0.082,
          lineHeight: 1.05,
          color: preset.palette.paper,
          background: hexToRgba(preset.palette.ink, 0.9),
          padding: `${base * 0.03}px ${base * 0.04}px`,
          borderRadius: base * 0.02,
          maxWidth: props.width * 0.84,
          opacity,
          transform: `translateY(${rise}px)`,
        }}
      >
        {props.hookTitle}
      </div>
    </AbsoluteFill>
  );
};

const EndFade: React.FC<{ props: RenderProps }> = ({ props }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const start = props.durationInFrames - Math.round(fps * 0.45);
  const opacity = interpolate(frame, [start, props.durationInFrames - 1], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  if (opacity <= 0) return null;
  return <AbsoluteFill style={{ background: getPreset(props.styleId).palette.paper, opacity }} />;
};

export const SafeAreaGuides: React.FC<{ width: number; height: number }> = ({ width, height }) => {
  const portrait = height >= width;
  const top = portrait ? height * 0.1 : height * 0.06;
  const bottom = portrait ? height * 0.2 : height * 0.1;
  const side = width * 0.06;
  const line = "rgba(217, 206, 255, 0.85)";
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: side, right: side, top, bottom, border: `2px dashed ${line}`, borderRadius: 12 }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: height / 2, height: 1, background: "rgba(217,206,255,0.35)" }} />
      <div style={{ position: "absolute", top: 0, bottom: 0, left: width / 2, width: 1, background: "rgba(217,206,255,0.35)" }} />
      <div style={{ position: "absolute", left: side + 12, top: top + 8, fontFamily: SANS, fontSize: 22, color: line, letterSpacing: 2 }}>SAFE AREA</div>
    </AbsoluteFill>
  );
};

export const Frameflow: React.FC<RenderProps> = (props) => {
  // user-added styles travel with the props; the renderer has no database
  registerStyles(props.styles);
  useFonts(props.baseUrl);
  const { fps } = useVideoConfig();
  const preset = getPreset(props.styleId);
  return (
    <AbsoluteFill style={{ background: preset.palette.paper }}>
      {props.scenes.map((scene) => {
        const lead = scene.transitionFrames;
        const from = scene.startFrame - lead;
        return (
          <Sequence key={scene.id} from={from} durationInFrames={scene.durationFrames + lead} layout="none">
            <SceneLayer scene={scene} props={props} />
          </Sequence>
        );
      })}
      <DipLayer props={props} />
      <Grain props={props} />
      <HookTitle props={props} />
      <CaptionLayer props={props} />
      <EndFade props={props} />
      {props.safeArea ? <SafeAreaGuides width={props.width} height={props.height} /> : null}
      {props.narrationUrl ? <Html5Audio src={props.narrationUrl} /> : null}
      {props.musicUrl ? (
        <Html5Audio src={props.musicUrl} loop volume={(f) => musicVolumeAt(f, fps, props.durationInFrames, props.words, props.musicVolume)} />
      ) : null}
    </AbsoluteFill>
  );
};
