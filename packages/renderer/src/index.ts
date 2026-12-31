import { registerRoot } from "remotion";
import { RemotionRoot } from "./Root.js";

registerRoot(RemotionRoot);

export { RemotionRoot } from "./Root.js";
export {
  EpisodeComposition,
  EpisodeCompositionContent,
  type EpisodeCompositionProps,
} from "./compositions/EpisodeComposition.js";
export * from "./scene/schema.js";
export * from "./engine/index.js";
export * from "./styles/index.js";
export * from "./overlays/index.js";
export * from "./maps/index.js";
export * from "./history/index.js";
