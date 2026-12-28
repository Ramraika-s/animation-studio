---
trigger: model_decision
description: Apply before selecting TTS/image/video/audio models, voices, music, SFX, fonts, or third-party assets, and before approving, scrubbing, or exporting any episode, Short, thumbnail, or licenses.json manifest for publication.
---

# Monetization, Licenses & Clean-Export Hygiene Bar (Studio Engine v2 — Shared)

Every published episode, Short, thumbnail, and forged asset must be 100% commercial-safe, auditable for YouTube monetization compliance, and free of hidden AI provenance or encoder metadata leaks. Full model/denylist lookup tables live in `.agents/skills/produce-episode/references/v2-studio-tables.md`.

## Target Outcomes
- **Validated License Ledger (`licenses.json`):** `strict_commercial_licenses` is permanently `true`. Every episode ships a `licenses.json` passing `EpisodeLicenseManifestSchema`, logging every voice, image, and video model, BGM track, SFX file, bundled font, and third-party asset with verified license, provider/author, and UTC timestamp. Retain reusable pack certificates under `assets/audio/_licenses/`.
- **Allowlisted Licenses ONLY (9 exact values):** `Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`, `Royalty-Free-Commercial` (Sonniss `#GameAudioGDC`, 99Sounds, Mixkit SFX, Sonilo, PacDV), `Indic-Open-Model-1.0` (auto-append required attribution to YouTube description *only* when Indic-Speak is used; omit otherwise), and `SIL-OFL-1.1` (offline `@fontsource/*` fonts).
- **Commercial-Safe Generative Stack:** Use exclusively allowlisted open-weights models (`FLUX.2 [klein] 4B`, `Qwen-Image-Edit-2511`, `rembg` with `birefnet-general`/`u2net`/`isnet-general-use`, `VoxCPM2`, `Qwen3-TTS`, `Dia 1.6B`, `Orpheus 3B`, `Indic Parler-TTS`, `Wan 2.1/2.2` / `LTX-Video` `Apache-2.0`, `MOSS-SoundEffect-v2.0`, `ACE-Step 1.5`).
- **Staged TTS Cutover & Clean-Attribution Discipline:** Keep `Chatterbox` banned-for-new-work (hard-banned Phase 3) and skip `Maya 2 Native` by default (`CC-BY-4.0` Mimi codec attribution avoidance) so YouTube descriptions stay clean.
- **Universal Clean-Export Metadata & Watermark Sanitization (5 Layers):**
  - **Images (`.png`):** Rebuild from raw pixel buffers (`Pillow` `pnginfo=None` or `magick -strip`) post-forge and pre-export to eliminate `tEXt`/`iTXt`/`zTXt`/`eXIf`/`caBX` (C2PA), prompts, seeds, and workflow JSONs. Keep forge logs strictly local/private.
  - **Audio (`.wav`/`.aac`):** Decode to raw `48 kHz` PCM, master, and strip RIFF `INFO`, ID3, and BWF tags.
  - **Video (`.mp4`):** Mandatory post-Remotion FFmpeg remux (`-map_metadata -1`, `-map_chapters -1`, `+bitexact`, **`-bsf:v filter_units=remove_types=6`**) wiping container/stream/chapter tags, `Lavf`/`Lavc`/`Made with Remotion`/`comment`, `uuid`/`C2PA`/`udta` atoms, and **H.264 x264 SEI NALs**.
  - **Automated Leak Gate (`npm run verify:exports`):** Run `ffprobe`, `exiftool`, and binary chunk/atom/SEI scanning across every deliverable `.png`, `.wav`, and `.mp4` (blocking stray `.xmp` or generator `.json` sidecars in `renders/`).

## Hard Never-Dos
- **NEVER** use banned/non-commercial/retired models: `XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `Voxtral`, `Higgs TTS 3`, `Kokoro-82M`, `edge-tts`, `FLUX.2 Klein 9B`, `bria-rmbg` (`rmbg-1.4`/`2.0`), or new-work `Chatterbox`.
- **NEVER** import `NC`, research-only, RemArc (e.g. BBC Sound Effects RemArc), incompatible share-alike, scraped, or unverified-provenance assets.
- **NEVER** deliver an episode with missing/invalid `licenses.json`, unstripped C2PA/prompt/`Made with Remotion`/`Lavf`/`Lavc`/SEI metadata, or stray `.xmp`/generator `.json` files in `renders/`.
