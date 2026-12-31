# 00 — Master Handoff & Phased Migration Plan (v2 Suite)

**Status:** Master Index & Execution Playbook for Antigravity (**Phases 1–5 COMPLETE & SIGNED OFF; Phase 6 Ready to Start**)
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
7. **Hybrid Cloud Execution Split (Voice vs. Asset Forge vs. Local):**
   - **Free Kaggle `GPU T4 x2` (Voice / TTS & Auditions ONLY):** Run `VoxCPM2`, `Maya 2 Native`, `Indic Parler-TTS`, and `Dia 1.6B` on `GPU T4 x2` (`1×` weekly quota clock — P100 retired Sept 15, 2026; shard heavy single-model batches across `cuda:0` + `cuda:1` for `2×` speed at `1×` cost; run multi-model proofs sequentially under `30 GiB` host RAM; `5400s` cutoff; hard stop at `>= 80%` weekly quota). **Mandatory GUI-vs-API Checkpoint:** Before ANY Kaggle run, save the ready-to-run `.ipynb` + job bundle locally and **STOP to ask the user**: *"Do you want to run this notebook yourself in the Kaggle Web GUI (and return the outputs), or should I push it via the Kaggle API?"* **NEVER** auto-push a Kaggle kernel via API without explicit per-run approval.
   - **Colab Pro (`A100` Default / `L4` Fallback, Pure Native `bf16`):** Run **`BTIMELINE2D.` Asset Forge** (`FLUX.2-klein-base-4B` + `Ep 08` LoRA), LoRA training, and **Layer 4 video clips (`FLF2V`/`I2V`)** on Colab Pro native `bf16` GPUs (`A100` default for 4–5× faster pure `bf16` at equal CU/img; `L4` 24 GiB fallback). **HARD NEVER-DO:** **NEVER** run `musubi-tuner` `FLUX.2-klein` `bf16` on non-`bf16` Tesla T4 GPUs (benchmarked `~14.6 min/img` software fallback vs `31.8 s/img` at `10.22 GiB` VRAM on `A100`).
   - **Local Fedora Workstation:** Run `rembg` background removal, `scrubPngFile()` / Clean-Export metadata & SEI scrubbing, `>= 15%` Alpha Edge-Clip Detector, anchor calibration, `d3-geo` Atlas, `verify:scene`, `qa:visual` + on-demand local `llama-server` (`Qwen3.5-4B-UD-Q8_K_XL.gguf`), and Remotion MP4 rendering.
8. **Locked `Buried Timeline` (`history`) Asset Forge & Option A Whole-Scene Standards (Signed Off Phase 5):**
   - **Primary Engine:** `black-forest-labs/FLUX.2-klein-base-4B` (`Apache-2.0`) + `btimeline2d_flux2_klein_4b_v1-000008.safetensors` (`Ep 08`), `28` steps, `CFG 4.0`, pure native `bf16` (`MEM_FLAGS = []`, single-retry OOM fallback `--fp8_scaled --fp8_text_encoder`). Colab Pro: **`L4` + High-RAM OFF** for small batches (cost-efficient), **`A100` + High-RAM OFF** for full episodes (`T4` hard-blocked).
   - **Option A Whole-Scene Primary Workflow (~75% of Episode):** Generate unified `1344×768` bright eye-level flat-stage `"Medium shot"` bases (`scene_beats` -> `scenes/<scene_id>/`, **`0.85–0.90`**, default **`0.90`**, Stage 1 pick saved as `base_reference.png`) with characters filling ~75–80% of frame height, then Stage 2 room-locked `--ci` `reaction_frames` (**`0.80`**, anchored **directly to `base_reference.png`** — never beat-to-beat chaining) + automatic `600 ms` `672×384` preview GIF. Episode-only `scenes/` & `panels/` stay out of `assets/library/history/`.
   - **Reusable Cutout Routing (~25% — `library/history/`):** **`0.95`** for isolated characters, `master_reference.png` candidates, reaction busts, `--ci` pose packs, and 2-frame action pairs; **`0.75`** for reusable flat-stage empty backdrops, standalone props/vehicles, and solid bottom-edge foreground barriers (never freestanding 4-legged open tables as `fg_occlusion`).
   - **Identity, Backdrop & Prompt Hygiene:** Stage 1 multi-seed pick first (chunkiest chibi master); inject verbatim `identity_anchor` (4–5 iconic traits) into every character `--ci` prompt anchored directly to `master_reference.png`. Flat RGB in Colab: `#F2EDE4` warm cream (full-body/props/barriers), `#DDE2E5` cool grey (busts). **NEVER** use `#8FA89B` sage-grey, literal `"dark oval shadow(s)"` (causes stray black coaster discs — write `"standing firmly on the floor"`), dark 3D stone halls under pasted cutouts, 4-step Distilled for expressive re-posing, or independent-seed/`2×2` 4-frame walks.
   - **Optional Fallback:** `Qwen/Qwen-Image-Edit-2511` (`Apache-2.0`) is demoted to an **optional fallback** strictly for rare high-precision in-place costume edits (`134.3 s/img`, `21.55 GiB` VRAM w/ fp8 layerwise casting + CPU offload vs FLUX's `31.8 s/img`, `10.22 GiB` VRAM).

---

## 3. Doctor Budgets & Single-Genre Isolation

Keep Antigravity's strict single-genre context hygiene intact throughout implementation:
- `GEMINI.md`: `< 10 KB` (`10,240 B`), `< 150` lines, strict single-genre routing table.
- `.agents/rules/*.md`: `< 12 KB` (`12,288 B`) per rule — **never drop, truncate, or weaken a binding contract or craft bar**; offload only pure static lookup tables to `references/`.
- `.agents/skills/**/SKILL.md`: `< 300` lines each.
- Aggregate workspace charter + rules + skills: `< 28,000` tokens (`~112,000 B`).
- **Rule Isolation:** When executing a genre-specific phase, load **only** that genre's rules/skills plus shared audio/visual/shorts/hygiene rules.

---

## 4. Phased Implementation Plan (With 2-Stage Verification Gates)

### Phase 1 — Rules, Hygiene & Clean-Export Foundation *(Local, Zero GPU — **COMPLETE**)*
- **Stage 1A (Implement):**
  - Sync `GEMINI.md`, `.agents/rules/*.md`, and `.agents/skills/` with Docs #0–#5 (Outcome + Craft Standards + Hard Never-Dos, unburned `.srt` default, `2:00` max Shorts, `shorts_only` mode, universal Checkpoint 2, clean-room metadata/SEI scrubbing).
  - Flip `studio_config.json` defaults (`burn_captions_*: false`, `max_duration_seconds: 120`), add `--burn-captions` CLI flag, hard-ban `Voxtral`, `Higgs TTS 3`, and `Chatterbox` (`11` banned models unchanged), and route `comedy` HI/Hinglish to `maya2_native` (`CC-BY-4.0` Kyutai Mimi 1-line attribution) while routing `history`/`dark_romance` EN to `voxcpm2`.
  - Build Image (`Pillow` raw-pixel rebuild), Audio (PCM → stripped AAC/WAV), and Video (`-map_metadata -1 -map_metadata:s:v -1 -map_metadata:s:a -1 -map_chapters -1 -fflags +bitexact -flags:v +bitexact -flags:a +bitexact -bsf:v filter_units=remove_types=6`) scrubbing helpers + `npm run verify:exports` leak checker (blocking `Made with Remotion`, `comment`, `Lavf`, `Lavc`, x264 SEI, C2PA/`caBX`, PNG text/EXIF chunks, RIFF/ID3 tags).
- **Stage 1B (Verify — PASSED):**
  - `npm run doctor` (`0 FAIL`, `GEMINI.md < 7 KB`, all rules `< 8 KB`, aggregate `< 20k` tokens), unit tests on scrubber + leak checker (inject fake C2PA/prompt/`Made with Remotion`/`Lavf`/SEI tags into temp PNG/MP4 and prove `verify:exports` catches and blocks them).

### Phase 2 — Sharded Asset Library, Edge-Clip Detector & Voice Audition Harness *(**COMPLETE**)*
- **Stage 2A (Implement):**
  - Scaffold sharded library router (`catalog_router.json` + `<= 25`-item shards + local `manifest.json` with descriptors, anchors, `associated_sfx`, `world_tag`, `license`) under `assets/library/{history,comedy,dark_romance}/`.
  - Add automated **Alpha Edge-Clip Detector** (`>= 15%` margin) to universal Checkpoint 2 pre-flight.
  - Build the **5-minute Kaggle `GPU T4 x2` Voice Audition & Benchmark harness** (`VoxCPM2 2B`, `Maya 2 Native`, `Dia 1.6B`, tuned `Orpheus 3B`, `Indic Parler-TTS` backup; `Qwen3-TTS 1.7B` auditioned and later removed from default routing) + in-Kaggle WER/audio-sanity auto-reroll gate.
- **Stage 2B (Verify — PASSED):**
  - Unit tests on sharding/routing, alpha edge-clip rejection, and manifest schema validation; Kaggle Voice Audition completed and winning voices selected by ear.

### Phase 3 — Voice, Audio Soundstage, Hard TTS Cutover & Rebased `.srt` Pipeline *(**COMPLETE**)*
- **Stage 3A (Implement):**
  - Lock chosen reference voices into `assets/library/<genre>/voices/`, switch `voice_routing` to the final locked stack (`voxcpm2` EN, `maya2_native` HI/Hinglish w/ 1-line `CC-BY-4.0` Mimi credit, `orpheus_3b` local EN backup, `indic_parler_tts` local/backup HI/Hinglish with `attn_implementation="eager"`, `dia_1_6b` 2-speaker banter; `qwen3_tts` removed from default routing), and keep **`Chatterbox` hard-banned**.
  - Wire thought-chunk synthesis (`8–18s`), dual-field `tts_text` / `subtitle_text` + `pronunciation_lexicon.json`, acoustic perspective filters (`radio_phone`, `internal_thought`, `hall_outdoor`), dynamic dead-air trimming + J-cut/L-cut overlaps, 3-layer soundstage (`associated_sfx` auto-layering), and per-Short time-rebased `.srt` export (Romanized Hinglish + display-only hard-profanity masking).
- **Stage 3B (Verify — PASSED):**
  - Audio/SRT unit tests + local smoke mix proving `48 kHz`, `-14 LUFS`, `-1.0 dBTP`, clean `00:00:00,000` Short `.srt` rebasing, and `0` leaked tags.

### Phase 4 — Shared Renderer Core: `d3-geo` Atlas, QA v2 & Local `llama-server` VLM Critic *(**COMPLETE — CURRENT CONSOLIDATION STOP GATE**)*
- **Stage 4A (Implement):**
  - Replace raw SVG map polygons with `d3-geo` + Natural Earth TopoJSON (Warm Vintage Atlas styling + `9:16` re-projection + `d3.geoContains` water/land route validation).
  - Upgrade `verify:scene` (clean-break strict v2 rules: domain physics, WCAG `4.5:1` contrast, collision detection, whitespace lint, `visual_intent`, exact genre hold ceilings `5000 / 7500 / 1200–2500 / 3500 / 4000 ms`, `continuity_state`, `world_tag`).
  - Upgrade `qa:visual` (5-point Shorts + 3-frame motion-transition strips + adaptive watermark backing + optional local `llama.cpp/build/bin/llama-server` VLM critic using `./models/Qwen3.5-4B-UD-Q8_K_XL.gguf` + `--mmproj ./models/mmproj-F16.gguf` + `--reasoning-budget 0`, on-demand start/stop, structured JSON output — zero Ollama).
- **Stage 4B (Verify — PASSED):**
  - `npm run build && npm run typecheck && npm test` + `d3-geo` catches deliberate ship-over-land test route and contrast linter catches dark-on-dark badge text. *(Post-4B Asset Forge consolidation: `BTIMELINE2D.` `FLUX.2-klein-base-4B` + `Ep 08` LoRA on Colab Pro `A100`/`L4` pure `bf16` locked via `build_colab_forge_notebook.py`.)*

### Phase 5 — *Buried Timeline* (`history`) Visual & Motion Engine v2 *(**COMPLETE & SIGNED OFF**)*
- **Stage 5A (Implement — COMPLETE):** Audited & aligned Doc #1 4-layer `12 fps` hybrid motion (anticipation/smear/overshoot springs, single side-stride cutout + procedural `12 fps` walk hop/slide, planted 2-frame front/three-quarter action pairs, auto-blinks/mouth-swaps, `12 fps`-quantized FLF2V integration), Option A whole-scene flat-stage beat playback (`whole_scene_plate`, `scene_focal_x`, `beat_frames`, bottom-occlusion `clipPath` mask), 3-plane parallax staging (`0.30x`/`0.60x`/`1.45x`, `waist_occlusion_y`, `occlusion_surface_y`, `ambient_tint`, true `sourceAspect` hero scaling), `d3-geo` Warm Vintage Atlas (`reveal_duration` NaN guard), modern gag templates (`FakeChatGag`, `VersusClashGag`, `ChecklistStrikeGag`, `PropPopupGag`), doctor headroom (`10 KB`/`150 L` charter, `12 KB`/rule, `28k` tokens), and reusable library search/ingest (`searchLibraryAssets`, `ingestForgeBundle` w/ `scenes/` & `panels/` separation + calibrated Edge-Clip).
- **Stage 5B (Verify — PASSED & SIGNED OFF):** Passed `npm run doctor` (`25 PASS, 0 WARN, 0 FAIL`), `npm run build && npm run typecheck && npm test`, `verify:scene`, `qa:visual -- --vlm` (local `llama-server` Qwen3.5-4B: `pass: true, score: 9/10, defects: []`), calibrated Alpha Edge-Clip on real FLUX cutouts, real-FLUX 3-plane preview (`phase5_real_flux_3plane_preview.jpg`), and Option A whole-scene flat-stage + `--ci` room-lock beat production lock (`forge_btimeline2d_colab.ipynb`). **Signed off.**

### Phase 6 — *Zero Survival Skills* (`comedy`) Engine v2 *(**NOT STARTED**)*
- **Stage 6A (Implement):** Implement Doc #3 bold flat-cartoon styling (`#FBF9F6` / `#1E1B1B`), dynamic Gag Registry (`PhoneScreenGag`, `ExpectationVsRealitySplit`, `BrainCommitteeGag`, `AnimeShockFreezeGag`, `TimeCardSlamGag`), `emotion_stage` + `deadpan_hold` (`1200–2500 ms`) tags, comedy override mouths/eye modes, and series/one-off cross-reuse catalog links.
- **Stage 6B (Verify):** Local visual smoke contact sheet + unit tests proving dynamic gag registration and `deadpan_hold` / `emotion_stage` rules pass cleanly. **Pause for user sign-off.**

### Phase 7 — *Midnight Alibi* (`dark_romance`) Engine v2 *(**NOT STARTED**)*
- **Stage 7A (Implement):** Implement Doc #4 3-tier shot grammar, 8-layer append-only neutral-key wardrobe compositor + `state_overlay` plates, real-time `lighting_profile` relighting, audio-reactive lighting beats (thunder flash, heartbeat pulse, phone glow), diegetic overlay registry, `"expression_swaps"` default (`"motion_comic_cuts"` accepted alias; vector `mouth_flaps` OFF), and `24 fps` I2V hero integration.
- **Stage 7B (Verify):** Local visual smoke contact sheet (wardrobe layer toggle, `obsessive_eye_shadow`, `tension_hold`, eye-strip insert, lighting relight) + `continuity_state` mismatch rejection test. **Pause for user sign-off.**

---

## 5. Clean-Break Policy (Legacy `ep01` Wiped)

- **`shows/history/skits/ep01-baltic-fleet-disaster/` and `.cache/` have been permanently wiped.** `assets/audio/` (`4.9 GB`, `1,083` tracks) and `./models/` (`Qwen3.5-4B-UD-Q8_K_XL.gguf`, `mmproj-F16.gguf`) are untouched and protected.
- Studio Engine v2 is a **clean break**: `verify:scene` and the renderer enforce strict v2 standards directly with **zero legacy `schema_version: "1.0.0"` workarounds** or backward-compatibility exemptions.