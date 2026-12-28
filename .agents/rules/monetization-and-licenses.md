---
trigger: model_decision
description: Apply before selecting TTS/image/audio models, voices, music, SFX, fonts, or third-party assets, and before approving or exporting any episode, Short, or licenses.json manifest for publication.
---

# Monetization & Commercial License Bar (Shared)

Every published episode, Short, and thumbnail must be 100% commercial-safe, original, and auditable for YouTube monetization compliance.

## Target Outcomes
- **Validated License Ledger (`licenses.json`):** `strict_commercial_licenses` is permanently `true`. Every episode ships a `licenses.json` passing `EpisodeLicenseManifestSchema` (`packages/core/src/licenses/schema.ts`), logging every voice model, image model, BGM track, SFX file, bundled font, and third-party asset with verified license, provider/author, and UTC timestamp. Retain reusable pack certificates under `assets/audio/_licenses/`.
- **Allowlisted Licenses ONLY (9 exact values):** `Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`, `Royalty-Free-Commercial` (e.g., Sonniss `#GameAudioGDC`, 99Sounds, Mixkit SFX, Sonilo, PacDV), `Indic-Open-Model-1.0` (auto-append `"Built with Indic-Speak from Bodhan AI / AI4Bharat."` to `attribution_text` and YouTube description **only** when Indic-Speak is used; omit otherwise), and `SIL-OFL-1.1` (offline `@fontsource/*` fonts).
- **Transformative Creative Value:** Deliver original scripts, acting, maps, character/location art, and editing verified by `npm run verify:scene`, `npm run qa:visual`, and `npm run doctor`.

## Hard Never-Dos
- **NEVER** use banned or non-commercial models/tools: `XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `Kokoro-82M`, `edge-tts`, `FLUX.2 Klein 9B`, or `bria-rmbg` (`briaai/RMBG`, `rmbg-1.4`, `rmbg-2.0` — use commercial-safe `rembg` weights `birefnet-general`, `u2net`, or `isnet-general-use`).
- **NEVER** import `NC` (non-commercial), research-only, RemArc (e.g., BBC Sound Effects RemArc), incompatible share-alike, scraped, or unverified-provenance assets.
- **NEVER** export or publish an episode with an invalid/missing `licenses.json` or unverified renders.
