# 00 — Master Handoff & Phased Migration Plan (v2 Suite)

**Status:** Master Index & Execution Playbook for Antigravity
**Core Rule:** Execute **one phase at a time**, with **Stage A (Build/Implement)** and **Stage B (Verify/Sign-Off)** inside each phase where needed. Stop after every stage and present outputs, diffs, and screenshots for user verification before advancing.

---

## 1. Document Suite & Source of Truth

| Doc | File | Primary Scope |
|---|---|---|
| **Doc #0** | `master_handoff_phased_migration_plan_v2.md` | Cross-doc overrides, phased build order, Stage A/B gates, doctor budgets, clean-break policy |
| **Doc #1** | `buried_timeline_visual_rig_engine_v2.md` | `history` (`Buried Timeline`) art bible, sharded asset library, 4-layer `12 fps` hybrid motion, `d3-geo` Vintage Atlas maps, modern gags |
| **Doc #2** | `voice_spoken_comedy_writing_pacing_v2.md` | Free `Apache-2.0` Kaggle TTS stack, staged TTS cutover, audition harness, voice library, thought-chunks, micro-cut pacing, 3-layer soundstage, unburned `.srt` policy |
| **Doc #3** | `zero_survival_skills_comedy_engine_v2.md` | `comedy` (`Zero Survival Skills`) bold flat-cartoon art bible, dual format, dynamic gag registry, series/one-off cross-reuse, anime cut-ins |
| **Doc #4** | `midnight_alibi_dark_romance_engine_v2.md` | `dark_romance` (`Midnight Alibi`) manhwa benchmarks, 3-tier shot grammar, 8-layer append-only wardrobe, `"expression_swaps"` default, audio-reactive lighting, continuity gate |
| **Doc #5** | `shorts_clean_export_hygiene_visual_qa_v2.md` | Native `9:16` Shorts (up to `2:00` max, `shorts_only` mode), Clean-Export metadata/watermark/SEI sanitization, 3-gate QA + local `llama-server` Qwen3.5-4B VLM critic |

---

## 2. Cross-Doc Overrides (Authoritative Precedence)

Whenever an earlier doc conflicts with a later studio-wide upgrade, apply this exact precedence:

1. **Captions Policy (Doc #2 Section 7 & Doc #5 supersede Doc #1 Section 8):**
   - Studio-wide default is **ZERO burned-in dialogue captions** (`burn_captions_16x9: false`, `burn_captions_9x16: false`) across all 3 channels on both `16:9` and `9:16`.
   - Dialogue subtitles ship via script-locked `.srt` files (`16:9` master + per-Short time-rebased `.srt`, Romanized Hinglish for Comedy, display-only hard-profanity masking).
   - Non-mutating `--burn-captions` CLI flag kept strictly for optional Reels/TikTok copies.
2. **Shorts Duration Ceiling (Doc #5 supersedes legacy `<= 60s` rule):**
   - Default extracted Short length is `45–58s`, **flexible up to `2:00` (`120s`) max** so strong stories/punchlines are never truncated.
3. **Clean-Export Sanitization (Doc #5 governs all 3 channels):**
   - All `.png`, `.wav`, and `.mp4` outputs undergo full clean-room metadata/C2PA/encoder-tag/SEI scrubbing (explicitly stripping `Made with Remotion`, `comment`, `Lavf`, `Lavc`, and H.264 x264 SEI NALs via `-bsf:v filter_units=remove_types=6`, plus PNG `tEXt`/`iTXt`/`zTXt`/`eXIf`/`caBX` and audio RIFF/ID3 tags) + automated `npm run verify:exports` leak check.
4. **Final Locked Voice Architecture (Supersedes Doc #2 Staged Defaults):**
   - **History (`Buried Timeline`) & Dark Romance (`Midnight Alibi`) -> `voxcpm2` (`openbmb/VoxCPM2`, `Apache-2.0`, native `48 kHz`):** Default **Controllable Voice Cloning** (`reference_wav_path`, per-line parenthesized emotion/pace direction, `denoise=False`, `cfg_value` `1.5–1.8`, `inference_timesteps=15`, `retry_badcase=True`) + opt-in **Hi-Fi Continuation Mode** (`prompt_wav_path` + `prompt_text` + `reference_wav_path`).
   - **Comedy (`Zero Survival Skills`, Hindi / Hinglish / Indian English) -> `maya2_native` (`maya-research/maya2-native`, `24 kHz` -> resampled to `48 kHz`):** 20 built-in voices + zero-shot cloning + optional LoRA hook, mandatory spoken-word text normalization (numbers, dates, symbols, currencies like `₹500`, URLs), and automatic 1-line `CC-BY-4.0` Kyutai Mimi codec credit in YouTube descriptions when used.
   - **Backups & Cutover:** `indic_parler_tts` (`attn_implementation="eager"` — never `"sdpa"` on `T5EncoderModel`) as Comedy backup; `orpheus_3b` local/EN backup only; `dia_1_6b` for 2-speaker banter; **`qwen3_tts` removed from default routing** (rejected by ear); **`Chatterbox` strictly hard-banned** (`11` banned models unchanged); `Voxtral` & `Higgs TTS 3` hard-banned.
5. **Exact Deterministic `verify:scene` Thresholds & Universal Checkpoint 2:**
   - **Dark Romance (`16:9`):** `tension_hold <= 7500 ms` (active parallax/particle/focus/expression motion required — never frozen).
   - **Dark Romance (`9:16` Shorts):** `<= 4000 ms` visual shift ceiling; default lip-sync mode is **`"expression_swaps"`** (`"motion_comic_cuts"` retained as an accepted backward-compatible alias).
   - **History & Comedy (`16:9`):** `<= 5000 ms` static-hold ceiling.
   - **History & Comedy (`9:16` Shorts):** `<= 3500 ms` visual shift ceiling.
   - **Comedy `deadpan_hold`:** `1200–2500 ms` explicit beat exemption (still clear of static-frame QA false positives).
   - **History Cold Opens:** `8–25s` (`12–25s` mini-skit default, `8–12s` punchy hook fallback; **first `15s` strictly clean of hard profanity** across all 3 channels).
   - **Universal Checkpoint 2:** Required across **ALL 3 genres** (`history`, `comedy`, `dark_romance`) for any newly forged raster/video assets, gated by `>= 15%` Alpha Edge-Clip Detection prior to Contact Sheet sign-off.
6. **Local VLM Visual Critic (`llama.cpp`, ZERO Ollama):**
   - Standardized 100% on local `llama-server` (`llama.cpp/build/bin/llama-server`) loading `./models/Qwen3.5-4B-UD-Q8_K_XL.gguf` + `--mmproj ./models/mmproj-F16.gguf` with `--reasoning-budget 0`, on-demand start/stop, and structured JSON output (strictly advisory).
7. **Permanent Kaggle Execution Rule (GUI-vs-API Checkpoint & GPU Tier Guidance):**
   - Before ANY Kaggle run (TTS synthesis, Voice Audition, Image Forge, Video FLF2V/I2V), save the ready-to-run `.ipynb` + job bundle locally and **STOP to ask the user**: *"Do you want to run this notebook yourself in the Kaggle Web GUI (and return the outputs), or should I push it via the Kaggle API?"*
   - **NEVER** auto-push a Kaggle kernel via API without explicit user approval for that run (API runs suffer long queue waits; GUI runs let the user start immediately and choose GPU tier).
   - Use **`GPU T4 x2`** (`1×` weekly quota clock — P100 retired Sept 15, 2026; shard heavy single-model batches across `cuda:0` and `cuda:1` for `2×` speed at `1×` cost; run multi-model proof/audition runs sequentially to stay safely under `30 GiB` host RAM).

---

## 3. Doctor Budgets & Single-Genre Isolation

Keep Antigravity's strict single-genre context hygiene intact throughout implementation:
- `GEMINI.md`: `< 7 KB` (`7,168 B`), `< 100` lines, strict single-genre routing table.
- `.agents/rules/*.md`: `< 8 KB` (`8,192 B`) per rule — **never drop, truncate, or weaken a binding contract or craft bar**; offload only pure static lookup tables to `references/`.
- `.agents/skills/**/SKILL.md`: `< 300` lines each.
- Aggregate workspace charter + rules + skills: `< 20,000` tokens (`~80,000 B`).
- **Rule Isolation:** When executing a genre-specific phase, load **only** that genre's rules/skills plus shared audio/visual/shorts/hygiene rules.

---

## 4. Phased Implementation Plan (With 2-Stage Verification Gates)

### Phase 1 — Rules, Hygiene & Clean-Export Foundation *(Local, Zero GPU)*
- **Stage 1A (Implement):**
  - Sync `GEMINI.md`, `.agents/rules/*.md`, and `.agents/skills/` with Docs #0–#5 (Outcome + Craft Standards + Hard Never-Dos, unburned `.srt` default, `2:00` max Shorts, `shorts_only` mode, universal Checkpoint 2, clean-room metadata/SEI scrubbing).
  - Flip `studio_config.json` defaults (`burn_captions_*: false`, `max_duration_seconds: 120`), add `--burn-captions` CLI flag, ban `Voxtral` & `Higgs TTS 3` (mark `Chatterbox` banned-for-new-work, `Maya 2 Native` skipped-by-default).
  - Build Image (`Pillow` raw-pixel rebuild), Audio (PCM → stripped AAC/WAV), and Video (`-map_metadata -1 -map_metadata:s:v -1 -map_metadata:s:a -1 -map_chapters -1 -fflags +bitexact -flags:v +bitexact -flags:a +bitexact -bsf:v filter_units=remove_types=6`) scrubbing helpers + `npm run verify:exports` leak checker (blocking `Made with Remotion`, `comment`, `Lavf`, `Lavc`, x264 SEI, C2PA/`caBX`, PNG text/EXIF chunks, RIFF/ID3 tags).
- **Stage 1B (Verify):**
  - Run `npm run doctor` (`0 FAIL`, `GEMINI.md < 7 KB`, all rules `< 8 KB`, aggregate `< 20k` tokens), unit tests on scrubber + leak checker (inject fake C2PA/prompt/`Made with Remotion`/`Lavf`/SEI tags into temp PNG/MP4 and prove `verify:exports` catches and blocks them). **Pause for user sign-off.**

### Phase 2 — Sharded Asset Library, Edge-Clip Detector & Voice Audition Harness
- **Stage 2A (Implement):**
  - Scaffold sharded library router (`catalog_router.json` + `<= 25`-item shards + local `manifest.json` with descriptors, anchors, `associated_sfx`, `world_tag`, `license`) under `assets/library/{history,comedy,dark_romance}/`.
  - Add automated **Alpha Edge-Clip Detector** (`>= 15%` margin) to universal Checkpoint 2 pre-flight.
  - Build the **5-minute Kaggle Voice Audition & Benchmark script** (`Qwen3-TTS 1.7B`, `VoxCPM2 2B`, `Dia 1.6B`, tuned `Orpheus 3B`, `Indic Parler-TTS` backup) + in-Kaggle WER/spoken-tag/prosody auto-reroll gate.
- **Stage 2B (Verify):**
  - Run unit tests on sharding/routing, alpha edge-clip rejection, and manifest schema validation; present Kaggle Voice Audition notebook ready to run once. **Pause for user sign-off (and user picks winning voices by ear).**

### Phase 3 — Voice, Audio Soundstage, Hard TTS Cutover & Rebased `.srt` Pipeline
- **Stage 3A (Implement):**
  - Lock chosen reference voices into `assets/library/<genre>/voices/`, switch `voice_routing` to the new `Apache-2.0` TTS stack, and **hard-ban `Chatterbox`** (keeping `Maya 2 Native` skipped-by-default).
  - Wire thought-chunk synthesis (`8–18s`), dual-field `tts_text` / `subtitle_text` + `pronunciation_lexicon.json`, acoustic perspective filters (`radio_phone`, `internal_thought`, `hall_outdoor`), dynamic dead-air trimming + J-cut/L-cut overlaps, 3-layer soundstage (`associated_sfx` auto-layering), and per-Short time-rebased `.srt` export (Romanized Hinglish + display-only hard-profanity masking).
- **Stage 3B (Verify):**
  - Run audio/SRT unit tests + a short local smoke mix proving `48 kHz`, `-14 LUFS`, `-1.0 dBTP`, clean `00:00:00,000` Short `.srt` rebasing, and `0` leaked tags. **Pause for user sign-off.**

### Phase 4 — Shared Renderer Core: `d3-geo` Atlas, QA v2 & Local `llama-server` VLM Critic
- **Stage 4A (Implement):**
  - Replace raw SVG map polygons with `d3-geo` + Natural Earth TopoJSON (Warm Vintage Atlas styling + `9:16` re-projection + `d3.geoContains` water/land route validation).
  - Upgrade `verify:scene` (clean-break strict v2 rules: domain physics, WCAG `4.5:1` contrast, collision detection, whitespace lint, `visual_intent`, exact genre hold ceilings `5000 / 7500 / 1200–2500 / 3500 / 4000 ms`, `continuity_state`, `world_tag`).
  - Upgrade `qa:visual` (5-point Shorts + 3-frame motion-transition strips + adaptive watermark backing + optional local `llama.cpp/build/bin/llama-server` VLM critic using `./models/Qwen3.5-4B-UD-Q8_K_XL.gguf` + `--mmproj ./models/mmproj-F16.gguf` + `--reasoning-budget 0`, on-demand start/stop, structured JSON output — zero Ollama).
- **Stage 4B (Verify):**
  - Run `npm run build && npm run typecheck && npm test` + verify `d3-geo` catches a deliberate ship-over-land test route and contrast linter catches dark-on-dark badge text. **Pause for user sign-off.**

### Phase 5 — *Buried Timeline* (`history`) Visual & Motion Engine v2
- **Stage 5A (Implement):** Implement Doc #1 4-layer `12 fps` hybrid motion (anticipation/smear/overshoot springs, `2–4f` mini-cycles, auto-blinks/mouth-swaps, `12 fps`-quantized FLF2V integration), 3-plane staging, and modern gag templates (`FakeChatGag`, `VersusClashGag`, `ChecklistStrikeGag`, `PropPopupGag`).
- **Stage 5B (Verify):** Local visual smoke contact sheet (doodle-chibi `#F6EFE2` / `#1C1815` ink, Vintage Atlas map, 3-frame smear strip, gag cutaway) + `verify:scene` + `qa:visual`. **Pause for user sign-off.**

### Phase 6 — *Zero Survival Skills* (`comedy`) Engine v2
- **Stage 6A (Implement):** Implement Doc #3 bold flat-cartoon styling (`#FBF9F6` / `#1E1B1B`), dynamic Gag Registry (`PhoneScreenGag`, `ExpectationVsRealitySplit`, `BrainCommitteeGag`, `AnimeShockFreezeGag`, `TimeCardSlamGag`), `emotion_stage` + `deadpan_hold` (`1200–2500 ms`) tags, comedy override mouths/eye modes, and series/one-off cross-reuse catalog links.
- **Stage 6B (Verify):** Local visual smoke contact sheet + unit tests proving dynamic gag registration and `deadpan_hold` / `emotion_stage` rules pass cleanly. **Pause for user sign-off.**

### Phase 7 — *Midnight Alibi* (`dark_romance`) Engine v2
- **Stage 7A (Implement):** Implement Doc #4 3-tier shot grammar, 8-layer append-only neutral-key wardrobe compositor + `state_overlay` plates, real-time `lighting_profile` relighting, audio-reactive lighting beats (thunder flash, heartbeat pulse, phone glow), diegetic overlay registry, `"expression_swaps"` default (`"motion_comic_cuts"` accepted alias; vector `mouth_flaps` OFF), and `24 fps` I2V hero integration.
- **Stage 7B (Verify):** Local visual smoke contact sheet (wardrobe layer toggle, `obsessive_eye_shadow`, `tension_hold`, eye-strip insert, lighting relight) + `continuity_state` mismatch rejection test. **Pause for user sign-off.**

---

## 5. Clean-Break Policy (Legacy `ep01` Wiped)

- **`shows/history/skits/ep01-baltic-fleet-disaster/` and `.cache/` have been permanently wiped.** `assets/audio/` (`4.9 GB`, `1,083` tracks) and `./models/` (`Qwen3.5-4B-UD-Q8_K_XL.gguf`, `mmproj-F16.gguf`) are untouched and protected.
- Studio Engine v2 is a **clean break**: `verify:scene` and the renderer enforce strict v2 standards directly with **zero legacy `schema_version: "1.0.0"` workarounds** or backward-compatibility exemptions.