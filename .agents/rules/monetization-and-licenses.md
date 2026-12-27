---
trigger: model_decision
description: Apply before selecting TTS/image/audio models, voices, music, SFX, fonts, or third-party assets, and before approving or exporting any episode, Short, or licenses.json manifest for publication.
---

# Monetization & Commercial License Bar

Every published episode and Short must be 100% commercial-safe, original, and cleanly documented for YouTube monetization compliance.

## Mandatory License Ledger (`licenses.json`)
- `strict_commercial_licenses` is permanently `true` in `studio_config.json`.
- Every episode must emit and validate `licenses.json` against `EpisodeLicenseManifestSchema` (`packages/core/src/licenses/schema.ts`).
- Log every voice model, image model, BGM track, SFX file, font, and third-party asset with verified license, provider/author, and UTC timestamp. Retain reusable audio license certificates under `assets/audio/_licenses/`.

## Allowlisted Commercial Licenses (ONLY)
Accept **only** these 9 exact license values:
- `Apache-2.0`
- `MIT`
- `CC0-1.0`
- `Public-Domain`
- `YouTube-Audio-Library`
- `Original-Work`
- `Royalty-Free-Commercial` (commercial video production libraries such as Sonniss `#GameAudioGDC`, 99Sounds, Mixkit SFX, Sonilo, PacDV; strictly prohibit non-commercial libraries like BBC Sound Effects RemArc)
- `Indic-Open-Model-1.0` (**conditional attribution rule:** auto-append `"Built with Indic-Speak from Bodhan AI / AI4Bharat."` to `attribution_text` and the YouTube episode description **only** when Indic-Speak is used in `licenses.json`; omit it when Indic-Speak is not used)
- `SIL-OFL-1.1` (offline bundled open-source typography via `@fontsource/*`)

Reject any `NC` (non-commercial), research-only, incompatible share-alike, scraped, or unverified-provenance asset.

## Banned Models & Tools (Hard Block)
Never use these non-commercial, research-only, or policy-risky models/tools (enforced by schema validation and `npm run doctor`):
- `XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `Kokoro-82M`, `edge-tts`
- `FLUX.2 Klein 9B`
- `bria-rmbg` (`briaai/RMBG`, `rmbg-1.4`, `rmbg-2.0` — use commercial-safe `rembg` weights `birefnet-general`, `u2net`, or `isnet-general-use`)

## Pre-Export Monetization Audit
- **Original Creative Value:** Deliver transformative scripts, acting, maps, framing, and editing—never repetitive template slop or copyrighted clips.
- **Automated Gate:** Run `npm run verify:scene -- <scene.json>` and `npm run doctor` before Checkpoint 3 sign-off and final render export to confirm valid `licenses.json` and zero banned models.
