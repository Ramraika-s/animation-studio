import type { ReactNode } from "react";
import type { CharacterPlacement, ResponsiveLayout } from "../engine/layout.js";
import type { SpeechInterval } from "../engine/motion.js";
import type { EpisodeScene, SceneShot, ShotCharacter } from "../scene/schema.js";

export interface StylePackBrandColors {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  muted?: string;
  surface?: string;
  text: string;
  font_family: string;
}

export interface StylePackRendererProps {
  scene: EpisodeScene;
  shot: SceneShot;
  frame: number;
  localFrame: number;
  timeMs: number;
  shotProgress: number;
  layout: ResponsiveLayout;
  brand: StylePackBrandColors;
  speechIntervalsByCharacter?: Record<string, SpeechInterval[]>;
}

export interface StylePackDefinition {
  id: string;
  displayName: string;
  renderShot: (props: StylePackRendererProps) => ReactNode;
}

const stylePackRegistry = new Map<string, StylePackDefinition>();

export function registerStylePack(pack: StylePackDefinition): void {
  stylePackRegistry.set(pack.id, pack);
}

export function hasStylePack(id: string): boolean {
  return stylePackRegistry.has(id);
}

export function listStylePacks(): string[] {
  return Array.from(stylePackRegistry.keys()).sort();
}

export function getStylePack(id: string): StylePackDefinition {
  const found = stylePackRegistry.get(id);
  if (!found) throw new Error(`Unknown style_pack "${id}". Registered packs: ${listStylePacks().join(", ")}`);
  return found;
}

export interface CharacterRenderContext {
  character: ShotCharacter;
  placement: CharacterPlacement;
  isSpeakingNow: boolean;
}
