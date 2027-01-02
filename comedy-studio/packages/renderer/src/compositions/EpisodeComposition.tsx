import type { ReactNode } from "react";
import { AbsoluteFill, Audio, useCurrentFrame, useVideoConfig } from "remotion";
import { computeShortAudioWindow, resolveAssetUrl } from "../engine/assets.js";
import { computeResponsiveLayout } from "../engine/layout.js";
import type { SpeechInterval } from "../engine/motion.js";
import {
  AnimatedCaptions,
  shouldBurnCaptions,
  type CaptionBurnFlags,
  type CaptionPageItem,
} from "../overlays/AnimatedCaptions.js";
import {
  BrandChrome,
  computeBrandChromeTiming,
} from "../overlays/BrandChrome.js";
import { getGenreTypography, useGenreFonts } from "../overlays/fonts.js";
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
    handle?: string;
    logo_src?: string;
    watermark_src?: string;
    watermark_position: "top_left" | "top_right" | "bottom_left" | "bottom_right";
    watermark_opacity: number;
    burn_watermark_16x9?: boolean;
    burn_watermark_9x16?: boolean;
    burn_captions_16x9?: boolean;
    burn_captions_9x16?: boolean;
    intro_style?: "none" | "cold_open_then_sting";
    intro_sting_duration_sec?: number;
    cold_open_default_sec?: number;
    mid_video_cta?: "none" | "subtle_lower_third";
    outro_end_screen_sec?: number;
    intro_video_src?: string;
    intro_sting_audio_src?: string;
    outro_bgm_src?: string;
  };
  captionFlags: CaptionBurnFlags;
  captionPages?: CaptionPageItem[];
  speechIntervalsByCharacter?: Record<string, SpeechInterval[]>;
  audioSrc?: string;
  shortId?: string;
}

/**
 * Pure SSR-testable render body for Episode16x9 and Short9x16 compositions.
 * Strictly gates `<AnimatedCaptions />` by both `captionFlags` AND per-category
 * `brand.burn_captions_16x9` / `brand.burn_captions_9x16` toggles.
 */
export function EpisodeCompositionContent(
  props: EpisodeCompositionProps & { frame: number; fps: number },
): ReactNode {
  const { frame, fps, scene, aspect, brand, shortId } = props;
  const typo = getGenreTypography(scene.style_pack, scene.language);

  const shortClip = shortId
    ? scene.shorts_clips.find((c) => c.short_id === shortId)
    : undefined;
  const effectiveAspect: AspectRatio = shortClip ? "9:16" : aspect;
  const audioWindow = computeShortAudioWindow(shortClip, fps);
  const timeMs = audioWindow.clipStartMs + (frame / fps) * 1000;

  const totalDurationMs = getEpisodeDurationMs(scene);
  const chromeTiming = computeBrandChromeTiming({
    aspect: effectiveAspect,
    totalDurationMs,
    ...(brand.intro_style ? { introStyle: brand.intro_style } : {}),
    ...(brand.intro_sting_duration_sec !== undefined
      ? { introStingDurationSec: brand.intro_sting_duration_sec }
      : {}),
    ...(brand.cold_open_default_sec !== undefined
      ? { coldOpenDefaultSec: brand.cold_open_default_sec }
      : {}),
    ...(scene.cold_open_end_ms !== undefined ? { coldOpenEndMs: scene.cold_open_end_ms } : {}),
    ...(brand.mid_video_cta ? { midVideoCta: brand.mid_video_cta } : {}),
    ...(brand.outro_end_screen_sec !== undefined
      ? { outroEndScreenSec: brand.outro_end_screen_sec }
      : {}),
  });

  const isOutro =
    effectiveAspect === "16:9" &&
    chromeTiming.outroDurationMs > 0 &&
    timeMs >= chromeTiming.outroStartMs;
  const isIntro =
    chromeTiming.showIntroSting &&
    timeMs >= chromeTiming.introStartMs &&
    timeMs < chromeTiming.introEndMs;
  const introProgress = isIntro
    ? (timeMs - chromeTiming.introStartMs) /
      Math.max(1, chromeTiming.introEndMs - chromeTiming.introStartMs)
    : 0;
  const isMidVideoCta =
    chromeTiming.showMidVideoCta &&
    timeMs >= chromeTiming.ctaStartMs &&
    timeMs < chromeTiming.ctaEndMs;

  const effectiveCaptionFlags: CaptionBurnFlags = {
    burn_16x9: props.captionFlags.burn_16x9 && (brand.burn_captions_16x9 ?? true),
    burn_9x16: props.captionFlags.burn_9x16 && (brand.burn_captions_9x16 ?? true),
  };
  const showCaptions = shouldBurnCaptions(effectiveAspect, effectiveCaptionFlags);

  const shot = getShotAtMs(scene.timeline, Math.min(timeMs, Math.max(0, totalDurationMs - 1)));
  if (!shot && !isOutro) {
    return <AbsoluteFill style={{ backgroundColor: brand.background }} />;
  }

  const renderShotBody = () => {
    if (!shot || isOutro) return null;
    const shotDurationMs = Math.max(1, shot.end_ms - shot.start_ms);
    const localMs = Math.max(0, timeMs - shot.start_ms);
    const localFrame = Math.floor((localMs / 1000) * fps);
    const shotProgress = Math.min(1, Math.max(0, localMs / shotDurationMs));

    const layout = computeResponsiveLayout({
      aspect: effectiveAspect,
      characters: shot.characters,
      reframeStrategy: shortClip?.reframe_strategy ?? "active_speaker",
      camera: shot.camera,
      shotProgress,
    });

    const stylePack = getStylePack(scene.style_pack);
    return (
      <>
        {stylePack.renderShot({
          scene,
          shot,
          frame,
          localFrame,
          timeMs,
          shotProgress,
          layout,
          brand: {
            ...brand,
            font_family: typo.displayStack,
          },
          ...(props.speechIntervalsByCharacter ? { speechIntervalsByCharacter: props.speechIntervalsByCharacter } : {}),
        })}

        {showCaptions ? (
          <AnimatedCaptions
            aspect={effectiveAspect}
            flags={effectiveCaptionFlags}
            pages={props.captionPages ?? []}
            timeMs={timeMs}
            region={layout.captionRegion}
            fontFamily={typo.captionStack}
            accentColor={brand.accent}
          />
        ) : null}
      </>
    );
  };

  return (
    <AbsoluteFill style={{ backgroundColor: brand.background }}>
      {props.audioSrc && !isOutro ? (
        <Audio
          src={resolveAssetUrl(props.audioSrc)}
          startFrom={audioWindow.startFrom}
          {...(audioWindow.endAt !== undefined ? { endAt: audioWindow.endAt } : {})}
        />
      ) : null}

      {renderShotBody()}

      <BrandChrome
        aspect={effectiveAspect}
        stylePack={scene.style_pack}
        language={scene.language}
        channelName={brand.channel_name}
        {...(brand.handle ? { handle: brand.handle } : {})}
        title={scene.title}
        {...(brand.logo_src ? { logoSrc: brand.logo_src } : {})}
        {...(brand.watermark_src ? { watermarkSrc: brand.watermark_src } : {})}
        burnWatermark16x9={brand.burn_watermark_16x9 ?? false}
        burnWatermark9x16={brand.burn_watermark_9x16 ?? false}
        watermarkOpacity={brand.watermark_opacity}
        position={brand.watermark_position}
        opacity={brand.watermark_opacity}
        fontFamily={typo.displayStack}
        primaryColor={brand.primary}
        secondaryColor={brand.secondary}
        accentColor={brand.accent}
        backgroundColor={brand.background}
        {...(brand.muted ? { mutedColor: brand.muted } : {})}
        {...(brand.surface ? { surfaceColor: brand.surface } : {})}
        textColor={brand.text}
        isIntro={isIntro}
        introProgress={introProgress}
        isMidVideoCta={isMidVideoCta}
        isOutro={isOutro}
        {...(brand.intro_video_src ? { introVideoSrc: brand.intro_video_src } : {})}
        {...(brand.intro_sting_audio_src ? { introStingAudioSrc: brand.intro_sting_audio_src } : {})}
        {...(brand.outro_bgm_src ? { outroBgmSrc: brand.outro_bgm_src } : {})}
        {...(scene.next_episode_tease ? { nextEpisodeTease: scene.next_episode_tease } : {})}
      />
    </AbsoluteFill>
  );
}

export function EpisodeComposition(props: EpisodeCompositionProps): ReactNode {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  useGenreFonts(props.scene.style_pack);
  return <EpisodeCompositionContent {...props} frame={frame} fps={fps} />;
}
