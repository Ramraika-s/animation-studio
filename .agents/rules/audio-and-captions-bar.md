---
trigger: model_decision
description: Apply when configuring TTS voices, running cloud/local synthesis, writing spoken scripts, aligning captions, exporting .srt, batching Rhubarb lip-sync, mixing dialogue/BGM/SFX, mastering loudness, or scrubbing audio metadata. Do NOT apply for purely visual layout or image generation tasks.
---

# Audio, Voice, Writing & Subtitles Quality Bar (Studio Engine v2 — Shared)

Audio drives emotion, clarity, comedic punch, and viewer retention. Deliver natural, studio-mixed `48 kHz` soundstages, authentic human-sounding voices, and script-locked unburned `.srt` tracks. Static model IDs, staged cutover dates, and exact parameter lookup tables live in `.agents/skills/produce-episode/references/v2-studio-tables.md`.

## Target Outcomes & Craft Standards
- **Commercial-Safe `Apache-2.0` Kaggle TTS Stack & Audition Library:**
  - Route primary synthesis to free, zero-attribution `Apache-2.0` models: **`VoxCPM2` (2B, `48 kHz` EN+HI/Hinglish)**, **`Qwen3-TTS` (1.7B, EN narrator/acting + 3s cloning)**, **`Dia 1.6B` (2-speaker `[S1]`/`[S2]` banter & cold-open skits)**, **`Orpheus 3B` (EN backup + local `llama.cpp` `Q8_0`)**, and **`Indic Parler-TTS` (HI/Hinglish variety)**.
  - Lock chosen `5–10s` `48 kHz` voice references inside `assets/library/<genre>/voices/<voice_id>/voice_profile.json` (and per-series `cast/` for Dark Romance).
  - Respect the **Staged TTS Cutover**: `Voxtral` & `Higgs TTS 3` banned Phase 1; `Chatterbox` banned-for-new-work Phase 1 -> **hard-banned Phase 3**; `Maya 2 Native` skipped-by-default (`CC-BY-4.0` Mimi codec). Keep Kaggle T4 x 2 defaults (`5400s` cutoff, CUDA-13/`float16` + `libcublas.so.12` guard, on-disk auto-resume). At **`>= 80%` weekly GPU usage**, **STOP and ask** (`colab_fallback` vs `local`).
- **Natural Acting, Thought-Chunks & Auto-Reroll Quality Gate:**
  - Group consecutive lines by the same speaker into **`2–4` sentence emotional thought-chunks (`8–18s`)**—never isolated 1-sentence robotic pitch drops. Slice word timestamps afterward via `faster-whisper`.
  - Validate every chunk inside Kaggle *before* saving: **WER check** against `subtitle_text`, **spoken-tag glitch detector** (catching literal `"laugh"`/`"sigh"` speech), and **speaking-rate/pitch variance check**. Auto-reroll failures up to `2–3` retries with adjusted seed/temperature.
  - Separate **`tts_text`** (phonetic hints via `pronunciation_lexicon.json`, Devanagari/phonetic Hindi) from **`subtitle_text`** (canonical English or Romanized Hinglish for `.srt`).
  - Write Checkpoint 1 `script.md` **for the ear**: contractions, short punchy clauses (`<= 14w` avg in History/Comedy), rhetorical interruptions, rule-of-three escalations, and inline direction tags (`[ENERGETIC]`, `[DEADPAN]`, `[FAST LIST]`, `[WHISPER]`, `[INTERNAL MONOLOGUE]`, `[BEAT 0.4s]`, `[BGM CUT]`).
- **Acoustic Scene Perspective, Micro-Cut Pacing & J/L-Cuts:**
  - Place voices in real space using lightweight FFmpeg presets: `clean_close` (default), `internal_thought` (close-mic warmth + `-18 dB` dreamy reverb), `radio_phone` (`300 Hz–3.4 kHz` bandpass + light static), `hall_outdoor` (`6–10%` spatial reverb).
  - Trim robotic inter-clause TTS dead air by beat tag: `60–120 ms` (`[FAST LIST]`), `160–240 ms` (standard narration), `350–550 ms` (`[BEAT 0.4s]` deadpan pause), and **`1000 ms` mid-roll breathers** (`~3–4 min`, `~7–8 min`, never mid-sentence). Preserve Dark Romance's unhurried breath rhythm—never speed-trim intimate pacing like comedy.
  - Add uniform `-55 dBFS` room tone with `10–15 ms` micro-crossfades across cuts (zero pops/clicks) and **`120–250 ms` J-cut/L-cut overlaps** to kill turn-based stiffness.
- **3-Layer Broadcast Soundstage (`48 kHz`, `-14 LUFS`, `-1.0 dBTP`):**
  1. **World Ambience Bed (`-34 to -40 dBFS`):** Continuous space bed (ocean/ship creak, rain on glass, canteen hum).
  2. **Action & Entity Foley (`-14 to -20 dBFS`):** Auto-layered from asset `manifest.json` `associated_sfx` bindings plus motion-synced SFX (`5 ms` pad + `5 ms` fade-in strictly on `one_shot` trims—never on loops/BGM).
  3. **Dynamic BGM & Punctuation:** Two-pass EBU R128 mastering (`-14 LUFS` / `-1.0 dBTP`), sidechain-ducked `-18 dB` beneath speech, with hard `[BGM CUT]` silence `150–250 ms` before major punchlines and dramatic swells on cliffhangers.
- **Zero Burned-In Dialogue Captions & Per-Short Rebased `.srt`:**
  - Studio default is **`burn_captions_16x9: false` and `burn_captions_9x16: false`** across all 3 channels (diegetic/UI art text stays). Keep a non-mutating `--burn-captions` CLI flag strictly for optional Reels/TikTok copies.
  - Automatically export script-locked `.srt` (`alignScriptWordsToAsrTimings`, Whisper for timing only) for the **`16:9` master AND every individual Short** (`<short_id>.en.srt`, **rebased cleanly to `00:00:00,000`**). Export Comedy Hinglish `.srt` in **Romanized Hinglish**.
- **Anti-Sanitization & Monetization-Smart Profanity:** Keep the **first `15s` strictly clean** of hard profanity. After the opening minute, preserve natural raw profanity/slang in `script.md` and `tts_text` (zero `"unalived"` euphemisms); apply **display-only masking** (`f*ck`, `sh*t`, `b*tch`, `c*nt`, `a*shole`) inside `.srt` only—never masking `blood`, `kill`, `murder`, `war`, or `dead`.
- **Lip-Sync & Clean-Room Audio Hygiene:** Batch Rhubarb in parallel via `generateLipSyncBatch` (`--threads 1`; `pocketSphinx` for `en`, `phonetic` for `hi`/`hinglish`) using **episode-absolute `timeMs`** strictly on speaking on-screen characters (Dark Romance defaults to `"expression_swaps"`, vector flaps OFF). Decode to raw `48 kHz` PCM before mastering and strip RIFF `INFO`, ID3, and BWF tags on export.

## Hard Never-Dos
- **NEVER** synthesize 150 isolated 1-sentence clips, leave robotic `450–800 ms` dead air, cut mid-sentence for mid-rolls, or place hard profanity in the first `15s`.
- **NEVER** burn dialogue captions by default, ship Whisper-hallucinated typos, leak `[BEAT]`/`<laugh>` tags into `.srt`, or forget to rebase per-Short `.srt` files to `00:00:00,000`.
- **NEVER** animate mouths on silent characters, run frame-0-relative lip-sync on mid-episode Shorts, or run sequential single-threaded Rhubarb loops.
- **NEVER** use banned/non-commercial/retired TTS models (`XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `Voxtral`, `Higgs TTS 3`, `edge-tts`, `Kokoro-82M`; `Chatterbox` banned-for-new-work -> hard-banned Phase 3) or silently auto-fallback past Kaggle's 80% quota guard.
