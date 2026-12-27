import type { ReactNode } from "react";
import { AbsoluteFill, Audio, useCurrentFrame, useVideoConfig } from "remotion";
import { computeShortAudioWindow, resolveAssetUrl } from "../engine/assets.js";
import { computeResponsiveLayout } from "../engine/layout.js";
import type { SimpleMouthCue } from "../engine/motion.js";
import {
  AnimatedCaptions,
  type CaptionBurnFlags,
  type CaptionPageItem,
} from "../overlays/AnimatedCaptions.js";
import { BrandChrome } from "../overlays/BrandChrome.js";
import {
  getEpisodeDurationMs,
  getShotAtMs,
  type AspectRatio,
  type EpisodeScene,
} from "../scene/schema.js";
import { getStylePack, type StylePackBrandColors } from "../styles/index.js";

export interface EpisodeCompositionProps {
  scene: EpisodeScene;
  aspect: AspectRatio;
  brand: StylePackBrandColors & {
    channel_name: string;
    watermark_src?: string;
    watermark_position: "top_left" | "top_right" | "bottom_left" | "bottom_right";
    watermark_opacity: number;
  };
  captionFlags: CaptionBurnFlags;
  captionPages?: CaptionPageItem[];
  lipsyncByCharacter?: Record<string, SimpleMouthCue[]>;
  audioSrc?: string;
  shortId?: string;
}

export function EpisodeComposition(props: EpisodeCompositionProps): ReactNode {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { scene, aspect, brand, shortId } = props;

  const shortClip = shortId
    ? scene.shorts_clips.find((c) => c.short_id === shortId)
    : undefined;
  const audioWindow = computeShortAudioWindow(shortClip, fps);
  const timeMs = audioWindow.clipStartMs + (frame / fps) * 1000;

  const shot = getShotAtMs(scene.timeline, timeMs);
  if (!shot) {
    return <AbsoluteFill style={{ backgroundColor: brand.background }} />;
  }

  const shotDurationMs = Math.max(1, shot.end_ms - shot.start_ms);
  const localMs = Math.max(0, timeMs - shot.start_ms);
  const localFrame = Math.floor((localMs / 1000) * fps);
  const shotProgress = Math.min(1, Math.max(0, localMs / shotDurationMs));

  const layout = computeResponsiveLayout({
    aspect,
    characters: shot.characters,
    reframeStrategy: shortClip?.reframe_strategy ?? "active_speaker",
    camera: shot.camera,
    shotProgress,
  });

  const stylePack = getStylePack(scene.style_pack);
  const totalDurationMs = getEpisodeDurationMs(scene);
  const isIntro = !shortClip && timeMs < 1500;
  const isOutro = !shortClip && totalDurationMs > 3000 && timeMs > totalDurationMs - 2000;

  return (
    <AbsoluteFill style={{ backgroundColor: brand.background }}>
      {props.audioSrc ? (
        <Audio
          src={resolveAssetUrl(props.audioSrc)}
          startFrom={audioWindow.startFrom}
          {...(audioWindow.endAt !== undefined ? { endAt: audioWindow.endAt } : {})}
        />
      ) : null}

      {stylePack.renderShot({
        scene,
        shot,
        frame,
        localFrame,
        timeMs,
        shotProgress,
        layout,
        brand,
        ...(props.lipsyncByCharacter ? { lipsyncByCharacter: props.lipsyncByCharacter } : {}),
      })}

      <AnimatedCaptions
        aspect={aspect}
        flags={props.captionFlags}
        pages={props.captionPages ?? []}
        timeMs={timeMs}
        region={layout.captionRegion}
        fontFamily={brand.font_family}
        accentColor={brand.accent}
      />

      <BrandChrome
        channelName={brand.channel_name}
        {...(brand.watermark_src ? { watermarkSrc: brand.watermark_src } : {})}
        position={brand.watermark_position}
        opacity={brand.watermark_opacity}
        fontFamily={brand.font_family}
        accentColor={brand.accent}
        isIntro={isIntro}
        isOutro={isOutro}
      />
    </AbsoluteFill>
  );
}
