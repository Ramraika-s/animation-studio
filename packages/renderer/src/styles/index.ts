import { registerStylePack } from "./registry.js";
import { parchmentDoodleAtlasStylePack } from "./parchmentDoodleAtlas.js";
import { snappyFlatToonStylePack } from "./snappyFlatToon.js";
import { noirManhwaCinemaStylePack } from "./noirManhwaCinema.js";

registerStylePack(snappyFlatToonStylePack);
registerStylePack(parchmentDoodleAtlasStylePack);
registerStylePack(noirManhwaCinemaStylePack);

export * from "./registry.js";
export * from "./snappyFlatToon.js";
export * from "./parchmentDoodleAtlas.js";
export * from "./noirManhwaCinema.js";
