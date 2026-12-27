import { registerStylePack } from "./registry.js";
import { oversimplifiedVectorStylePack } from "./oversimplifiedVector.js";
import { rgBucketComicStylePack } from "./rgBucketComic.js";
import { webtoon25dDramaStylePack } from "./webtoon25dDrama.js";

registerStylePack(rgBucketComicStylePack);
registerStylePack(oversimplifiedVectorStylePack);
registerStylePack(webtoon25dDramaStylePack);

export * from "./registry.js";
export * from "./rgBucketComic.js";
export * from "./oversimplifiedVector.js";
export * from "./webtoon25dDrama.js";
