# Studio Engine v2 — Static Reference Tables

Pure static lookup tables offloaded from `.agents/rules/*.md` so binding rules stay focused on Outcomes, Craft Standards, and Hard Never-Dos.

## 1. Final Locked Commercial-Safe TTS Model Roster
| Model | Repo ID | License | Primary Studio Role | Key Capabilities |
|---|---|---|---|---|
| **VoxCPM2 (2B)** | `openbmb/VoxCPM2` | `Apache-2.0` | Primary History & Dark Romance | Native `48 kHz`; Controllable Cloning default (`denoise=False`, `cfg_value` `1.5–1.8`, `inference_timesteps=15`, `retry_badcase=True`) + opt-in Hi-Fi Continuation |
| **Maya 2 Native** | `maya-research/maya2-native` | `Apache-2.0` weights + `CC-BY-4.0` Mimi codec | Primary Comedy (HI / Hinglish / Indian EN) | `24 kHz` -> `48 kHz`; 20 built-in voices, zero-shot cloning, optional LoRA hook, mandatory text normalization; auto 1-line `CC-BY-4.0` Mimi credit |
| **Dia 1.6B** | `nari-labs/dia` | `Apache-2.0` | 2-Character Banter & Cold-Open Skits | Single-pass `[S1]`/`[S2]` dialogue with `(laughs)`, `(sighs)`, `(coughs)` |
| **Orpheus 3B** | `unsloth/orpheus-3b-0.1-ft` | `Apache-2.0` | Local / EN Backup Only | Hardened in `kaggle_tts_worker.py` + local `llama.cpp` `Q8_0` |
| **Indic Parler-TTS** | `ai4bharat/indic-parler-tts` | `Apache-2.0` | Comedy HI / Hinglish Backup | 69 named voices across 20+ Indian languages; MUST use `attn_implementation="eager"` |

## 2. Banned, Deprecated & Removed-From-Default Models
| Model / Tool | Status | Phase | Reason |
|---|---|---|---|
| `XTTS-v2` | **HARD BANNED** | Phase 1 | Coqui Public Model License (non-commercial) |
| `MMS-TTS` | **HARD BANNED** | Phase 1 | `CC-BY-NC-4.0` (non-commercial) |
| `Dia2` | **HARD BANNED** | Phase 1 | Research / educational card restriction |
| `VibeVoice` | **HARD BANNED** | Phase 1 | Non-commercial / restricted |
| `Fish Audio S2-Pro` | **HARD BANNED** | Phase 1 | Non-commercial / restricted |
| `Voxtral` | **HARD BANNED** | Phase 1 | `CC-BY-NC` (non-commercial) |
| `Higgs TTS 3` | **HARD BANNED** | Phase 1 | Restricted / non-commercial |
| `edge-tts` | **HARD BANNED** | Phase 1 | Unofficial scraping of proprietary service |
| `Kokoro-82M` | **HARD BANNED** | Phase 1 | Removed studio legacy model |
| `FLUX.2 Klein 9B` | **HARD BANNED** | Phase 1 | Non-commercial license (use `FLUX.2 [klein] 4B`, `Apache-2.0`) |
| `bria-rmbg` (`rmbg-1.4` / `2.0`) | **HARD BANNED** | Phase 1 | Non-commercial weights (use `rembg` with `birefnet-general`, `u2net`, `isnet-general-use`) |
| `Chatterbox` (`MIT`) | **HARD BANNED** | Phase 3 | Retired Aug 2026; irreversible PerTh audio watermark (`11` banned models unchanged) |
| `Qwen3-TTS` (`Apache-2.0`) | **Removed from default routing** | Pre-Phase 4 | Rejected by ear during audition (not license-banned) |

## 3. Commercial-Safe Image & Video Forge Stack (Hybrid Cloud Split)
| Role | Model / Tool | License | Target Use & Runtime |
|---|---|---|---|
| **History Primary Raster & Option A Beats** | `black-forest-labs/FLUX.2-klein-base-4B` + `btimeline2d_flux2_klein_4b_v1-000008.safetensors` (`Ep 08`, `28` steps, `CFG 4.0`, pure `bf16`) | `Apache-2.0` | **Colab Pro pure `bf16` (High-RAM OFF: `L4` small batches / `A100` full episodes; T4 blocked).** Option A whole-scene bases **`0.85–0.90`** (`0.90`) + room-locked `--ci` beats **`0.80`** (~75%, `scenes/`); cutouts/busts **`0.95`**, backdrops/props/solid barriers **`0.75`** (~25%). `#F2EDE4` cream, `#DDE2E5` busts (no `#8FA89B`, no literal oval shadows). |
| General Master Image Forge | `black-forest-labs/FLUX.2-klein-4B` | `Apache-2.0` | Non-history masters (never for expressive Buried Timeline chibi re-posing) |
| **Optional Edit Fallback** | `Qwen/Qwen-Image-Edit-2511` (`GGUF` + Lightning) | `Apache-2.0` | Optional fallback strictly for rare high-precision in-place costume edits (`134.3 s/img`, `21.55 GiB` VRAM w/ fp8 + CPU offload); Dark Romance wardrobe edits |
| Alpha Matting | `rembg` (`birefnet-general` / `u2net` / `isnet-general-use`) | `MIT` | **Local Fedora only** (never in Colab), after `>= 15%` breathing room check |
| FLF2V / I2V Hero Motion | `Wan 2.1 / 2.2` or `LTX-Video` | `Apache-2.0` | **Colab Pro `A100`/`L4`**, quantized `12 fps` History/Comedy FLF2V; `24 fps` Dark Romance I2V |
| Audio Forge (Niche Gaps) | `OpenMOSS-Team/MOSS-SoundEffect-v2.0` (`<= 30s`, `48 kHz`) / `ACE-Step 1.5` | `Apache-2.0` / `MIT` | Missing niche SFX/BGM only |

## 4. Clean-Export 5-Layer Sanitization Reference (`npm run verify:exports`)
| Layer | Asset | Mandatory Method / Flags |
|---|---|---|
| **A** | Source Models | Allowlisted self-hosted open-weights only; zero watermarked/NC/retired APIs |
| **B** | `.png` (Sprites, BG, CG, Thumbs) | `Pillow` raw-pixel rebuild (`Image.new` + pixel copy, `pnginfo=None`) or `magick -strip`; strips `tEXt`, `iTXt`, `zTXt`, `eXIf`, `caBX` (C2PA) |
| **C** | `.wav` / `.aac` | Decode to raw `48 kHz` PCM, master (`-14 LUFS`, `-1.0 dBTP`), strip RIFF `INFO`, ID3, BWF tags |
| **D** | `.mp4` (`16:9` & `9:16`) | Mandatory post-Remotion FFmpeg pass: `-map_metadata -1 -map_metadata:s:v -1 -map_metadata:s:a -1 -map_chapters -1 -fflags +bitexact -flags:v +bitexact -flags:a +bitexact -bsf:v filter_units=remove_types=6`; strip `uuid`/`C2PA`/`udta` atoms |
| **E** | Leak Check (`verify:exports`) | `ffprobe` + `exiftool` + binary chunk/atom/SEI scan; **FAIL** on `c2pa`, `caBX`, `SynthID`, `ComfyUI`, `AUTOMATIC1111`, `Made with Remotion`, `comment`, `Lavf`, `Lavc`, `x264` SEI, prompt/seed/workflow strings, stray `.xmp` or generator `.json` inside `renders/` |

## 5. Deterministic `verify:scene` Pacing, Cold-Open & Audio Ceilings
| Genre | `16:9` Static Hold | `9:16` Short Shift Ceiling | Special Beat Exemption | Cold Open |
|---|---|---|---|---|
| **Buried Timeline (`history`)** | `<= 5000 ms` | `<= 3500 ms` | — | `8–25s` (`12–25s` mini-skit default, `8–12s` hook fallback; first `15s` clean) |
| **Zero Survival Skills (`comedy`)** | `<= 5000 ms` | `<= 3500 ms` | `deadpan_hold`: `1200–2500 ms` (no duplicate-frame fail); `emotion_stage` whitelisted | `8s` cold open -> `2s` sting (first `15s` clean) |
| **Midnight Alibi (`dark_romance`)** | `<= 7500 ms` (`tension_hold`, active motion required) | `<= 4000 ms` | Default lip-sync: `"expression_swaps"` (`"motion_comic_cuts"` alias) | `8–10s` in-medias-res -> `2s` sting -> `SerifTimeCard` (first `15s` clean) |
| **All Genres — Shorts Duration** | — | Default `45–58s`, max **`120s` (`2:00`)** | Modes: extracted cutdown (`0` overflow) or `shorts_only`; `payoff_cut` / `seamless_loop` | `0–2s` instant hook, first `15s` clean |

## 6. Dynamic Dead-Air Trimming & Acoustic Perspective Presets
- **Inter-Clause Dead-Air Targets:** `[FAST LIST]` `60–120 ms` · standard narration `160–240 ms` · `[BEAT 0.4s]` deadpan pause `350–550 ms` · mid-roll breathers (`~3–4 min`, `~7–8 min`) `1000 ms` · anti-click room tone `-55 dBFS` with `10–15 ms` micro-crossfades.
- **J-Cut / L-Cut Overlaps:** `120–250 ms` audio/visual bleed across cuts.
- **FFmpeg Vocal Perspectives:** `clean_close` (default) · `internal_thought` (close-mic warmth + `-18 dB` dreamy reverb) · `radio_phone` (`300 Hz–3.4 kHz` bandpass + subtle static) · `hall_outdoor` (`6–10%` spatial reverb).

## 7. Local Open-Weights VLM Visual Critic (`llama.cpp`, Zero Ollama)
- **Binary:** `llama.cpp/build/bin/llama-server` (on-demand start before QA tile scan, clean stop immediately after).
- **Weights (gitignored at `./models/`):** `./models/Qwen3.5-4B-UD-Q8_K_XL.gguf` (`5.6 GB`) + `--mmproj ./models/mmproj-F16.gguf` (`642 MB`).
- **Required Flags:** `--mmproj ./models/mmproj-F16.gguf --reasoning-budget 0` with structured JSON response schema.
- **Role:** Advisory-only second pair of eyes over `qa_contact_sheet.png` tiles flagging spatial/logic/crop/text-collision anomalies before human Checkpoint 3 sign-off.
