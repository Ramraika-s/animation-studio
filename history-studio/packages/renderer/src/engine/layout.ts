import type {
  AspectRatio,
  CameraSpec,
  ReframeStrategy,
  ShotCharacter,
} from "../scene/schema.js";

export const CANVAS_16X9 = { width: 1920, height: 1080 } as const;
export const CANVAS_9X16 = { width: 1080, height: 1920 } as const;

/**
 * YouTube Shorts UI chrome safe margins (in 1080x1920 coordinates).
 * Keeps speakers, props, and burned captions clear of top search/audio bar,
 * right-side like/comment/share buttons, and bottom title/subscribe area.
 */
export const SHORTS_SAFE_ZONE = {
  top: 180,
  bottom: 380,
  left: 60,
  right: 160,
} as const;

export interface BoxRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CharacterPlacement extends BoxRegion {
  character_id: string;
  scale: number;
  zIndex: number;
  panelClip?: "top" | "bottom";
}

export interface ResponsiveLayout {
  aspect: AspectRatio;
  canvasWidth: number;
  canvasHeight: number;
  safeZone: BoxRegion;
  placements: CharacterPlacement[];
  captionRegion: BoxRegion;
  dividerY: number | null;
  cameraTranslateX: number;
  cameraTranslateY: number;
  cameraScale: number;
}

export interface ComputeLayoutOptions {
  aspect: AspectRatio;
  characters: ReadonlyArray<ShotCharacter>;
  reframeStrategy?: ReframeStrategy;
  camera: CameraSpec;
  shotProgress?: number; // 0..1
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function computeResponsiveLayout(options: ComputeLayoutOptions): ResponsiveLayout {
  const { aspect, characters, camera } = options;
  const strategy = options.reframeStrategy ?? "active_speaker";
  const progress = clamp(options.shotProgress ?? 0, 0, 1);

  if (aspect === "16:9") {
    const safeZone: BoxRegion = {
      x: 96,
      y: 64,
      width: CANVAS_16X9.width - 192,
      height: CANVAS_16X9.height - 128,
    };

    const slotCenters: Record<string, { cx: number; cy: number; scale: number; z: number }> = {
      left: { cx: 480, cy: 610, scale: 1.0, z: 2 },
      center: { cx: 960, cy: 610, scale: 1.05, z: 3 },
      right: { cx: 1440, cy: 610, scale: 1.0, z: 2 },
      foreground: { cx: 960, cy: 700, scale: 1.25, z: 4 },
      background: { cx: 960, cy: 520, scale: 0.78, z: 1 },
    };

    const placements: CharacterPlacement[] = characters.map((char) => {
      const anchor = slotCenters[char.slot] ?? slotCenters.center!;
      const w = Math.round(420 * anchor.scale);
      const h = Math.round(640 * anchor.scale);
      return {
        character_id: char.character_id,
        x: Math.round(anchor.cx - w / 2),
        y: Math.round(anchor.cy - h / 2),
        width: w,
        height: h,
        scale: anchor.scale,
        zIndex: char.is_speaking ? anchor.z + 2 : anchor.z,
      };
    });

    return {
      aspect,
      canvasWidth: CANVAS_16X9.width,
      canvasHeight: CANVAS_16X9.height,
      safeZone,
      placements,
      captionRegion: { x: 260, y: 860, width: 1400, height: 160 },
      dividerY: null,
      cameraTranslateX: Math.round(-camera.pan_x * 160),
      cameraTranslateY: Math.round(-camera.pan_y * 90),
      cameraScale: camera.zoom,
    };
  }

  // Native 9:16 Shorts re-composition (NEVER a blind center-crop!)
  const safeZone: BoxRegion = {
    x: SHORTS_SAFE_ZONE.left,
    y: SHORTS_SAFE_ZONE.top,
    width: CANVAS_9X16.width - SHORTS_SAFE_ZONE.left - SHORTS_SAFE_ZONE.right, // 860
    height: CANVAS_9X16.height - SHORTS_SAFE_ZONE.top - SHORTS_SAFE_ZONE.bottom, // 1360
  };
  const captionHeight = 200;
  const captionRegion: BoxRegion = {
    x: safeZone.x + 20,
    y: safeZone.y + safeZone.height - captionHeight,
    width: safeZone.width - 40,
    height: captionHeight,
  };
  const stageBottomY = captionRegion.y - 24;
  const stageHeight = stageBottomY - safeZone.y;

  if (strategy === "vertical_split_screen" && characters.length >= 2) {
    const gap = 12;
    const panelH = Math.floor((stageHeight - gap) / 2);
    const dividerY = safeZone.y + panelH + Math.floor(gap / 2);
    const topChar = characters.find((c) => c.is_speaking) ?? characters[0]!;
    const bottomChar = characters.find((c) => c.character_id !== topChar.character_id) ?? characters[1]!;

    const placements: CharacterPlacement[] = [
      {
        character_id: topChar.character_id,
        x: safeZone.x,
        y: safeZone.y,
        width: safeZone.width,
        height: panelH,
        scale: 1.0,
        zIndex: 2,
        panelClip: "top",
      },
      {
        character_id: bottomChar.character_id,
        x: safeZone.x,
        y: safeZone.y + panelH + gap,
        width: safeZone.width,
        height: panelH,
        scale: 1.0,
        zIndex: 2,
        panelClip: "bottom",
      },
    ];

    return {
      aspect,
      canvasWidth: CANVAS_9X16.width,
      canvasHeight: CANVAS_9X16.height,
      safeZone,
      placements,
      captionRegion,
      dividerY,
      cameraTranslateX: 0,
      cameraTranslateY: 0,
      cameraScale: Math.min(1.15, camera.zoom),
    };
  }

  if (strategy === "dramatic_pan") {
    const rawPanOffset = (progress - 0.5) * 140;
    const placements: CharacterPlacement[] = characters.map((char, idx) => {
      const w = Math.min(safeZone.width - 40, 560);
      const h = Math.min(stageHeight - 20, 820);
      const spread = characters.length > 1 ? (idx - (characters.length - 1) / 2) * 120 : 0;
      const desiredX = safeZone.x + (safeZone.width - w) / 2 + spread;
      const clampedX = clamp(desiredX, safeZone.x, safeZone.x + safeZone.width - w);
      return {
        character_id: char.character_id,
        x: Math.round(clampedX),
        y: Math.round(safeZone.y + (stageHeight - h) / 2),
        width: w,
        height: h,
        scale: 1.05,
        zIndex: char.is_speaking ? 4 : 2,
      };
    });

    // Clamp horizontal pan so active characters never slide outside the 9:16 safe zone
    let minAllowedPan = -70;
    let maxAllowedPan = 70;
    for (const p of placements) {
      minAllowedPan = Math.max(minAllowedPan, safeZone.x - p.x);
      maxAllowedPan = Math.min(maxAllowedPan, safeZone.x + safeZone.width - (p.x + p.width));
    }
    const clampedPan =
      minAllowedPan <= maxAllowedPan ? clamp(rawPanOffset, minAllowedPan, maxAllowedPan) : 0;

    return {
      aspect,
      canvasWidth: CANVAS_9X16.width,
      canvasHeight: CANVAS_9X16.height,
      safeZone,
      placements,
      captionRegion,
      dividerY: null,
      cameraTranslateX: Math.round(clampedPan),
      cameraTranslateY: 0,
      cameraScale: Math.min(1.25, Math.max(1.05, camera.zoom)),
    };
  }

  // Default: "active_speaker" — focuses the active speaking character cleanly inside safe zone
  const speaker = characters.find((c) => c.is_speaking) ?? characters[0];
  const placements: CharacterPlacement[] = [];
  if (speaker) {
    const w = Math.min(safeZone.width, 720);
    const h = Math.min(stageHeight, 980);
    placements.push({
      character_id: speaker.character_id,
      x: Math.round(safeZone.x + (safeZone.width - w) / 2),
      y: Math.round(safeZone.y + (stageHeight - h) / 2),
      width: w,
      height: h,
      scale: 1.12,
      zIndex: 3,
    });
  }

  return {
    aspect,
    canvasWidth: CANVAS_9X16.width,
    canvasHeight: CANVAS_9X16.height,
    safeZone,
    placements,
    captionRegion,
    dividerY: null,
    cameraTranslateX: 0,
    cameraTranslateY: 0,
    cameraScale: Math.min(1.2, camera.zoom),
  };
}
