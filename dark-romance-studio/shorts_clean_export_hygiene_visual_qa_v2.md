# 05 — Standalone Viral Shorts, Clean-Export Hygiene & Visual QA v2

**Status:** Locked Blueprint — **Phase 1–4 Stage B Verified (Synced to `studio_config.json`)**
**Scope:** Studio-Wide (`history`, `comedy`, `dark_romance`).
**Core Philosophy:** **Quality over speed** (never truncate a great Short just to force `< 60s`, never leak AI provenance metadata in deliverable files, and never pass broken physics/readability silently). Every rule defines **Target Outcomes + Hard Never-Dos**.

---

## 1. Native Vertical Shorts Engine v2 (Up to `2 Min` Max)

Shorts are never naive `16:9` center-crops. Every Short runs through a **native `1080×1920` full-bleed vertical pass** (zero filmstrip borders) with channel-matched pacing.

### 1.1 Two Supported Production Modes
1. **Extracted + Re-Directed Cutdowns (`2–4` per `16:9` episode):**
   - Starts from an approved episode window, snaps `[startMs, endMs]` strictly to exact shot/silence boundaries (**`0` overflow frames** bleeding into adjacent shots), and **re-stages the vertical composition** (swapping wide side-by-side layouts for vertical split-screens, eye-strips, tighter zooms, and faster visual beats).
2. **`shorts_only` Standalone Original Mode:**
   - Used **when the user explicitly requests standalone Shorts**, OR **when no strong self-contained Short can be crafted from a parent `16:9` episode**.
   - Written, voiced, staged, and rendered directly for native `9:16` without requiring a parent `16:9` episode.

### 1.2 Duration Ceiling & Ending Styles
- **Target Duration:** Default `45–58s` for tight punchy retention, **flexible up to `2:00` (`120s`) max** (matching YouTube Shorts' extended ceiling). **NEVER truncate or rush a strong story/punchline just to force `< 60s`.**
- **Ending Styles:**
  - `payoff_cut` *(default)*: Ends cleanly on the final comedic button, historical irony, or dramatic cliffhanger.
  - `seamless_loop` *(opt-in for tight `25–45s` gag/fact Shorts)*: Matches the closing line and visual frame back into frame `0` with a clean audio tail fade.

### 1.3 Channel-Specific `9:16` Pacing & Hook Grammar
- **All Channels:** Hook lands inside **`0–2s`** (cold action, absurd visual, or sharp line; first **`15s` strictly clean** of hard profanity).
- **Midnight Alibi (`history`):** Visual beat or camera/pose shift every **`<= 3500 ms` (`3.5s`)**; `Midnight Alibi` Vintage Atlas maps are **re-projected specifically for tall `9:16` framing** so coastlines and routes stay centered clear of overlays.
- **Midnight Alibi (`comedy`):** Visual shift every **`<= 3500 ms` (`3.5s`)** except explicit `deadpan_hold` beats (`1200–2500 ms`); max **`0–1` dramatic anime shock cut-in** per Short.
- **Midnight Alibi (`dark_romance`):** Tighter **`<= 4000 ms` (`4.0s`)** shifts using manhwa eye-strips, split-panel inserts, and focus pulls (faster than `16:9`'s `<= 7500 ms` active `tension_hold`), ending on a sharp teaser cut.

### 1.4 Native `9:16` Safe Zone, Adaptive Watermark & `.srt` Policy
- **Safe Box:** Keep faces, eyes, key props, and diegetic UI text strictly inside the Shorts safe zone (clear of top status/search bar, bottom handle/description overlay, and right-side engagement rail).
- **Adaptive Watermark Backing:** Wrap `@handle` in a subtle translucent dark-pill/outline halo (or switch ink/ivory contrast automatically based on local background luminance) so watermarks never wash out over light parchment maps or pale skies.
- **Unburned Default + Rebased `.srt` (Per Doc #2):**
  - Default `burn_captions_9x16: false` and `burn_captions_16x9: false`.
  - Automatically export a **time-rebased `.srt` per Short** (`<short_id>.en.srt`, starting at `00:00:00,000`, clipped to exact `[startMs, endMs]`, Romanized Hinglish for Comedy, display-only masking on hard profanity, raw voice audio after `15s`).
  - Retain a **non-mutating `--burn-captions` CLI flag** strictly for optional copies targeting platforms without native `.srt` upload (Instagram Reels / TikTok). Never mutate `studio_config.json`.

---

## 2. Clean-Export Metadata & Watermark Sanitization Spec (Universal)

Enforced across **all 3 channels** so zero hidden AI provenance, prompts, seeds, or encoder signatures leak into any deliverable `.png`, `.wav`, or `.mp4`—leaving manual platform disclosure 100% in the creator's control.

### Layer A — Source-Model Hygiene & Locked Stack
- Use exclusively allowlisted self-hosted open-weights models (`cagliostrolab/animagine-xl-4.0` + `Ep 08` LoRA primary for `history` on Free Kaggle T4 x2 `A100`/`L4` pure `bf16`, `Nano Banana 3` optional fallback for rare in-place costume edits, `VoxCPM2`, `Maya 2 Native` w/ 1-line `CC-BY-4.0` Kyutai Mimi codec credit, `Dia 1.6B`, `VoxCPM2`, `Maya 2 Native`, `Wan 2.1/2.2` / `LTX-Video` `Apache-2.0`).
- **Hard-Banned (`11` models + `Kokoro-82M`):** `XTTS-v2`, `Voxtral`, `Dia2`, `Fish Audio S2-Pro`, `VibeVoice`, `Higgs TTS 3`, `MMS-TTS`, `edge-tts`, `Kokoro-82M`, `cagliostrolab/animagine-xl-4.0`, `bria-rmbg`, and **`Chatterbox`** (retired Aug 2026; PerTh audio watermark).
- **Removed from Default Routing:** `voxcpm2` (rejected by ear during audition; NOT license-banned).

### Layer B — Image & Thumbnail Scrubbing (Post-Forge & Pre-Export)
- Rebuild every forged sprite, background, CG plate, and final thumbnail PNG from raw pixel buffers (`Pillow` `Image.new` + pixel copy / `pnginfo=None`, or `magick -strip`) to strip all PNG `tEXt`, `iTXt`, `zTXt`, `eXIf`, and `caBX` (C2PA) chunks, prompts, seeds, and workflow JSONs.
- Keep internal prompts/seeds strictly inside private local `manifest.json` / forge logs—never in deliverable folders.

### Layer C — Audio Scrubbing (Post-TTS & Pre-Mux)
- Decode generated clips to raw `48 kHz` PCM, run mastering (`-14 LUFS`, `-1.0 dBTP`) + room tone + foley + BGM ducking, and export AAC with stripped RIFF `INFO`, ID3, and BWF tags.

### Layer D — Video Container, Stream & H.264 SEI Scrubbing (`16:9` & `9:16` MP4)
- Final encode / remux (mandatory post-Remotion pass on **every** MP4) must wipe container, stream, chapter metadata, `Lavf`/`Lavc`/`Made with Remotion`/`comment` tags, AND H.264 x264 SEI NAL units:
  ```bash
  -map_metadata -1 -map_metadata:s:v -1 -map_metadata:s:a -1 -map_chapters -1 \
  -fflags +bitexact -flags:v +bitexact -flags:a +bitexact \
  -bsf:v filter_units=remove_types=6
  ```
- Strip stray `uuid` / C2PA / `udta` atoms and ensure zero `.xmp` or generator `.json` sidecars sit inside `renders/`.

### Layer E — Automated Post-Export Leak-Check Gate (`npm run verify:exports`)
- Run `ffprobe` (format/stream tags & chapters), `exiftool`, and binary chunk/atom/SEI string scanning across every output `.png`, `.wav`, and `.mp4`.
- **Hard FAIL** if any prompt text, seed strings, workflow JSON, model names, `c2pa` / `caBX`, `SynthID`, `ComfyUI`, `AUTOMATIC1111`, `Made with Remotion`, `comment`, `Lavf`, `Lavc`, or `x264` SEI signatures remain, or if stray `.xmp` / generator `.json` sidecars exist in `renders/`.

---

## 3. Visual, Physics, Logic & Audio-Sync QA v2 (3 Gates)

### Gate 1 — Hard Structural & Domain-Logic Checks (`npm run verify:scene`)
- **Spatial & Domain Physics:**
  - Naval paths validated against Natural Earth land polygons via `d3.geoContains` (fails if waypoints cross dry land unless tagged `portage` / `canal` / `landing`).
  - Land units stay on land unless tagged `amphibious` / `crossing`; aircraft stay unconstrained.
  - Historical/world-tag consistency: blocks anachronistic props/locations (e.g., smartphone inside `gothic_manor` or `1904` battle).
- **Grounding, Continuity & Pacing:**
  - Characters anchored to floor/desk planes (foreground occlusion aligned to waist/desk anchors).
  - Enforces *Midnight Alibi* `continuity_state` (wardrobe, outerwear on/off, hair state, visible injuries/marks across continuous scenes).
  - Genre-aware deterministic hold ceilings (**clean break — zero legacy v1 exceptions**): `<= 5000 ms` History/Comedy `16:9`, `<= 7500 ms` animated `tension_hold` Dark Romance `16:9` (active parallax/particle/focus/expression motion required), `1200–2500 ms` `deadpan_hold` Comedy, `<= 3500 ms` History/Comedy `9:16` Shorts, `<= 4000 ms` Dark Romance `9:16` Shorts; whitelists `backdrop_mode: "emotion_stage"` in Comedy only.
  - Requires concrete `visual_intent` per shot linking visuals directly to spoken lines.
- **Typography & Readability Lint:**
  - Minimum **WCAG `4.5:1` contrast** on badges/stamps/UI overlays.
  - Bounding-box collision detector flagging overlapping labels, map markers, compass roses, or watermarks against the `9:16` safe zone.
  - Whitespace/ligature check flagging crushed words (`crossingtheir`) and leaked TTS tags (`<laugh>`, `[BEAT]`) in `.srt` or diegetic cards.

### Gate 2 — Universal Asset-Level Pre-Checkpoint-2 Hygiene (All 3 Genres)
- **Alpha Edge-Clip Detector:** Scans every forged transparent sprite's alpha border (`top`, `left`, `right`, plus `bottom` unless intentionally waist-up/desk-lean) with `>= 15%` breathing margin; auto-rejects sliced hats, hands, or props and escalates to surgical regen before reaching Checkpoint 2.
- **Aspect-Ratio & Anchor Check:** Verifies zero stretching, minimum resolution/sharpness, and confirms `manifest.json` anchor points land inside opaque pixels.

### Gate 3 — Expanded `npm run qa:visual` (Stills + Motion Strips + Local `automated checks` VLM Critic)
- Renders stills for `16:9` (cold open, act boundaries, hero CG/FLF2V shots, cliffhanger/outro), all `3` thumbnails, and **all Shorts at `5` sample points (`START`, `25%`, `50%`, `75%`, `END`)**.
- **3-Frame Motion-Transition Strip:** Captures `(t-1, t, t+1)` around key `12 fps` smear/pose swaps and `24 fps` I2V hero shots to confirm fluid motion with zero morphing glitches.
- Flags blank/low-variance frames, duplicate consecutive Short samples (respecting Comedy `deadpan_hold`), and boundary-bleed flashes on rendered MP4 tail frames (`-0.12s`, `-0.04s`, last frame).
- **Optional Local VLM Visual Critic (`automated checks`, ZERO Ollama):**
  - Runs on-demand via `automated checks/build/bin/automated checks` loading `./models/QA Contact Sheet-UD-Q8_K_XL.gguf` + `--mmproj ./models/mmproj-F16.gguf` with `--reasoning-budget 0` (start/stop cleanly around the QA pass, structured JSON output). Scans `qa_contact_sheet.png` tiles purely to flag visual/logic anomalies (*"ship crosses landmass"*, *"text overlaps face"*, *"sliced hat"*, *"floating cutout"*) as advisory warnings before manual Checkpoint 3 review.