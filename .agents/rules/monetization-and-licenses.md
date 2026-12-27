---
trigger: model_decision
description: Apply before selecting models, voices, music, SFX, fonts, or external assets, and before approving or exporting any episode or Short for publication.
---

# Monetization & Commercial License Bar

Every published episode and Short must be 100% commercial-safe, original, and cleanly documented for YouTube monetization compliance.

## Mandatory License Ledger (`licenses.json`)
- `strict_commercial_licenses` is permanently `true` in `studio_config.json`.
- Every episode must emit and validate a per-episode `licenses.json` conforming to `EpisodeLicenseManifestSchema` (`packages/core/src/licenses/`).
- Every voice model, image model, BGM track, SFX file, font, and third-party asset used in an episode must be logged with its verified license, provider/author, and timestamp. Any required attribution must be included in `attribution_text` and surfaced in the episode description.

## Allowlisted Commercial Licenses (ONLY)
Accept **only** these exact license values:
- `Apache-2.0`
- `MIT`
- `CC0-1.0`
- `Public-Domain`
- `YouTube-Audio-Library`
- `Original-Work`
- `Royalty-Free-Commercial` (permitted for commercial video production: Sonniss `#GameAudioGDC`, 99Sounds, Mixkit SFX, Sonilo, PacDV; strictly prohibit non-commercial libraries such as BBC Sound Effects RemArc)
- `Indic-Open-Model-1.0` (commercial-safe with mandatory attribution: `"Built with Indic-Speak from Bodhan AI / AI4Bharat."`)
- `SIL-OFL-1.1` (offline bundled open-source typography via `@fontsource/*`)

Reject non-commercial (`NC`), research-only, share-alike traps incompatible with commercial publishing, unlicensed scrapes, or assets with unclear provenance. If an asset's license cannot be verified, do not use it.

## Banned Models & Tools (Hard Block)
Never use the following non-commercial, research-only, or policy-risky models/tools for published output (enforced by schema validation):
- `XTTS-v2`
- `MMS-TTS`
- `Dia2`
- `VibeVoice`
- `Fish Audio S2-Pro`
- `FLUX.2 Klein 9B`
- `edge-tts`
- `bria-rmbg` (including `briaai/RMBG`, `rmbg-1.4`, `rmbg-2.0` — CC BY-NC non-commercial; use commercial-safe `rembg` weights `birefnet-general`, `u2net`, or `isnet-general-use`)

## YouTube Monetization Safety
- **Original Creative Value:** Transform scripts, character acting, editing, maps, and narration into clearly original, value-adding entertainment/education—never mass-produced repetitive slop or reused copyrighted clips.
- **No Unlicensed IP:** Do not imitate protected brand logos, rip copyrighted background music, or lift third-party artwork/frames.
- **Audit Before Export:** Verify `licenses.json` passes validation and zero banned models appear before Checkpoint 3 preview sign-off and final render export.
