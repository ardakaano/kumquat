"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { Captions, Maximize2, Pause, Play, ScanLine, SkipBack } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/common/ui";
import type { Bundle } from "@/components/common/types";
import { Timeline } from "./Timeline";
import { Frameflow } from "@/remotion/Frameflow";
import { buildRenderProps } from "@/shared/render";
import { formatDuration } from "@/shared/format";
import { cn } from "@/lib/utils";
import type { AppSettings, Format } from "@/shared/types";

export function PreviewPane({
  bundle,
  playerRef,
  selectedSceneId,
  selectedWord,
  onSelectWord,
  onChangeFormat,
  onNudge,
  seekRequest,
}: {
  bundle: Bundle;
  playerRef: RefObject<PlayerRef | null>;
  selectedSceneId: string | null;
  selectedWord: number | null;
  onSelectWord: (i: number | null) => void;
  onChangeFormat: (f: Format) => void;
  onNudge: (index: number, patch: { startMs?: number; endMs?: number }) => void;
  seekRequest: { sceneId: string; n: number } | null;
}) {
  const { project, scenes, settings } = bundle;
  const [safeArea, setSafeArea] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);

  const media = useMemo(() => {
    const pid = project.id;
    const url = (id: string | null | undefined) => (id ? `/api/projects/${pid}/media/${id}` : null);
    return {
      baseUrl: "",
      image: (id: string) => url(id)!,
      narration: () => url(project.audio?.normalizedAssetId),
      music: () => url(project.options.music.assetId),
    };
  }, [project.id, project.audio?.normalizedAssetId, project.options.music.assetId]);

  const props = useMemo(
    () =>
      buildRenderProps({
        project,
        scenes,
        settings: { output: { fps: settings.fps, musicDuckLevel: settings.musicDuckLevel, grain: settings.grain } } as AppSettings,
        media,
        safeArea,
        captionsVisible: captions,
      }),
    [project, scenes, settings.fps, settings.musicDuckLevel, settings.grain, media, safeArea, captions],
  );

  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    p.addEventListener("frameupdate", onFrame);
    p.addEventListener("play", onPlay);
    p.addEventListener("pause", onPause);
    p.addEventListener("ended", onPause);
    return () => {
      p.removeEventListener("frameupdate", onFrame);
      p.removeEventListener("play", onPlay);
      p.removeEventListener("pause", onPause);
      p.removeEventListener("ended", onPause);
    };
  }, [playerRef, props.durationInFrames]);

  const lastSeek = useRef(0);
  useEffect(() => {
    if (!seekRequest || seekRequest.n === lastSeek.current) return;
    lastSeek.current = seekRequest.n;
    const scene = props.scenes.find((s) => s.id === seekRequest.sceneId);
    if (scene) playerRef.current?.seekTo(Math.min(props.durationInFrames - 1, scene.startFrame));
  }, [seekRequest, props.scenes, props.durationInFrames, playerRef]);

  const toggle = () => {
    const p = playerRef.current;
    if (!p) return;
    if (p.isPlaying()) p.pause();
    else p.play();
  };

  const seekMs = (ms: number) => playerRef.current?.seekTo(Math.max(0, Math.min(props.durationInFrames - 1, Math.round((ms / 1000) * props.fps))));
  const ratio = props.width / props.height;
  const totalMs = (props.durationInFrames / props.fps) * 1000;
  const currentMs = (frame / props.fps) * 1000;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 lg:p-5">
      <div className="min-h-[260px] flex-1 [container-type:size]" aria-label="Video preview">
        <div className="grid h-full w-full place-items-center">
          <div
            className="relative overflow-hidden rounded-xl border border-border bg-black shadow-[0_20px_60px_-20px_rgba(0,0,0,0.7)]"
            style={{ width: `min(100cqw, calc(100cqh * ${ratio}))`, aspectRatio: `${props.width} / ${props.height}` }}
          >
            <Player
              ref={playerRef}
              component={Frameflow as unknown as React.ComponentType<Record<string, unknown>>}
              inputProps={props as unknown as Record<string, unknown>}
              durationInFrames={props.durationInFrames}
              fps={props.fps}
              compositionWidth={props.width}
              compositionHeight={props.height}
              style={{ width: "100%", height: "100%" }}
              controls={false}
              clickToPlay
              doubleClickToFullscreen
              acknowledgeRemotionLicense
              spaceKeyToPlayOrPause={false}
              numberOfSharedAudioTags={4}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-panel px-3 py-2">
        <Button variant="ghost" size="icon" aria-label="Back to start" onClick={() => playerRef.current?.seekTo(0)}><SkipBack /></Button>
        <Button size="icon" aria-label={playing ? "Pause (Space)" : "Play (Space)"} onClick={toggle}>{playing ? <Pause /> : <Play />}</Button>
        <span className="min-w-[96px] font-mono text-[12px] tabular-nums text-muted-foreground">{formatDuration(currentMs)}.{String(Math.floor((currentMs % 1000) / 100))} / {formatDuration(totalMs)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(1, props.durationInFrames - 1)}
          value={Math.min(frame, props.durationInFrames - 1)}
          onChange={(e) => playerRef.current?.seekTo(Number(e.target.value))}
          aria-label="Seek"
          className="mx-1 h-1 min-w-[120px] flex-1 cursor-pointer accent-[#9A80F5]"
        />
        <Button variant={safeArea ? "secondary" : "ghost"} size="sm" aria-pressed={safeArea} onClick={() => setSafeArea((v) => !v)} title="Safe-area guides"><ScanLine data-icon="inline-start" /> Safe area</Button>
        <Button variant={captions ? "secondary" : "ghost"} size="sm" aria-pressed={captions} onClick={() => setCaptions((v) => !v)} title="Caption visibility"><Captions data-icon="inline-start" /> Captions</Button>
        <Segmented label="Canvas ratio" value={project.format} onChange={onChangeFormat} options={[{ value: "9:16", label: "9:16" }, { value: "16:9", label: "16:9" }]} className="scale-90" />
        <Button variant="ghost" size="icon" aria-label="Fullscreen" onClick={() => playerRef.current?.requestFullscreen()}><Maximize2 /></Button>
      </div>

      <div className={cn(!project.audio && "opacity-80")}>
        <Timeline bundle={bundle} frame={frame} fps={props.fps} selectedSceneId={selectedSceneId} selectedWord={selectedWord} onSeekMs={seekMs} onSelectWord={onSelectWord} onNudge={onNudge} />
      </div>
    </div>
  );
}
