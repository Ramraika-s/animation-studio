---
trigger: model_decision
description: Apply when planning, designing, reviewing, or building visual compositions, animation cadence, camera choreography, thumbnails, or visual QA in dark-romance-studio.
---

# Anti-AI Visual Bar (dark-romance-studio v3)

- Animate characters on `12 fps` twos on a `24 fps` timeline (`quantizeAnimFrame`). Never use `Math.random()`.
- Maintain >= 3 purposeful framing/camera shifts per minute. Avoid static holds > `5.0s` in `16:9` (except approved genre holds).
- Use clean pose/expression swaps, `POOF!` smoke clouds, and `faster-whisper`-synced head-bob/squash-stretch cadence — zero brittle mouth overlays.
- Verify every hero cutout passes `1000px` canonical Alpha-BBox normalization (`y=1000` base, true alpha, non-clipped edges).
- Run `npm run verify:scene` and `npm run qa:visual` before exporting MP4s.
