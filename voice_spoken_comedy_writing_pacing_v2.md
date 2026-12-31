# 02 — Voice, Spoken-Comedy Writing & Pacing Engine v2

**Status:** Locked Blueprint — **Synced to `studio_config.json` & Phase 4 Stage B**

**Scope:** Shared studio-wide audio, voice, writing, and subtitle architecture (`history`, `comedy`, `dark_romance`) with strict per-genre cadence and casting contracts.

**Cross-Doc Sync Notice:** **Doc #0 Section 2 Rule 4 (Final Locked Voice Architecture) supersedes the earlier staged audition defaults below (`VoxCPM2` for History/Dark Romance EN, `Maya 2 Native` for Comedy HI/Hinglish w/ 1-line `CC-BY-4.0` Mimi credit, `qwen3_tts` removed from default routing, `Chatterbox` hard-banned).** **Section 7 (`Zero Burned-In Dialogue Captions Everywhere`) supersedes the legacy burned-in captions section of `buried_timeline_visual_rig_engine_v2.md`.**

**Core Philosophy:** **Quality over speed** (run Voice/TTS on free **Kaggle `GPU T4 x2`** with mandatory GUI-vs-API user approval before any push; never compromise vocal authenticity or comedic timing). Every rule below defines **Target Outcomes + Hard Never-Dos** while leaving implementation freedom open to the best engineering solution.

---

## 1. Final Locked Commercial-Safe Kaggle TTS Stack (100% Free)

All primary voice engines run on free **Kaggle `GPU T4 x2`** GPUs (`1×` weekly quota clock; shard single-model batches on `cuda:0`+`cuda:1`; `5400s` cutoff; GUI-vs-API user approval checkpoint before any run) under commercial-safe licenses.

| Model | License | Primary Studio Role | Key Capabilities |
| :--- | :--- | :--- | :--- |
| **`VoxCPM2` (`openbmb/VoxCPM2`, 2B)** | `Apache-2.0` | **Primary History & Dark Romance (EN)** | Native **`48 kHz`** output; default **Controllable Voice Cloning** (`reference_wav_path`, per-line parenthesized emotion/pace direction, `denoise=False`, `cfg_value` `1.5–1.8`, `inference_timesteps=15`, `retry_badcase=True`) + opt-in **Hi-Fi Continuation Mode**. |
| **`Maya 2 Native` (`maya-research/maya2-native`)** | `Apache-2.0` weights + `CC-BY-4.0` Mimi codec | **Primary Comedy (Hindi / Hinglish / Indian EN)** | `24 kHz` -> resampled to `48 kHz`; 20 built-in voices + zero-shot cloning + optional LoRA hook, mandatory spoken-word text normalization (numbers, dates, symbols, currencies like `₹500`, URLs), and automatic 1-line `CC-BY-4.0` Kyutai Mimi codec credit in YouTube descriptions when used. |
| **`Dia 1.6B` (`nari-labs/dia`)** | `Apache-2.0` | **2-Character Banter & Cold-Open Skits** | Generates an entire `[S1]`/`[S2]` back-and-forth conversation in a single pass with realistic interruptions and inline non-verbals (`(laughs)`, `(sighs)`, `(coughs)`). |
| **`Orpheus 3B` (`unsloth/orpheus-3b-0.1-ft`)** | `Apache-2.0` | **Local / English Backup Only** | Already hardened in `kaggle_tts_worker.py` (`5400s` cutoff, CUDA-13 guard, on-disk auto-resume) + local `llama.cpp` `Q8_0`. |
| **`Indic Parler-TTS` (`ai4bharat`)** | `Apache-2.0` | **Comedy Hindi / Hinglish Backup** | 69 named voices across 20+ Indian languages; MUST use `attn_implementation="eager"` (never `"sdpa"` on `T5EncoderModel`). |

### 1.1 Explicitly Banned & Removed-From-Default Models (Hard Never-Do)
* **HARD BANNED (`11` models + `Kokoro-82M`):** `Fish Audio S2-Pro`, `VibeVoice`, `Higgs TTS 3`, `XTTS-v2`, `Voxtral` (`CC BY-NC`), `Dia2` (research/educational card restriction), `MMS-TTS`, `edge-tts`, `Kokoro-82M`, `FLUX.2 Klein 9B`, `bria-rmbg`, and **`Chatterbox`** (`MIT`, retired Aug 2026, irreversible PerTh audio watermark).
* **Removed from Default Routing:** **`Qwen3-TTS` (`Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign`, `Apache-2.0`)** — auditioned in Phase 2 and removed from default routing (rejected by ear; NOT license-banned).

---

## 2. 5-Minute Kaggle Voice Audition & Sharded Voice Casting Library

### 2.1 Kaggle `GPU T4 x2` Voice Audition & Benchmark Harness *(Completed Phase 2)*
Before locking default models per channel, the lightweight Kaggle audition harness (`packages/cloud/python/kaggle_voice_audition.py`) rendered the exact same 30-second test reels across candidates (`VoxCPM2 2B`, `Maya 2 Native`, `Qwen3-TTS 1.7B`, `Dia 1.6B`, tuned `Orpheus 3B`, `Indic Parler-TTS`). Human ears locked **`VoxCPM2`** for EN (`history`/`dark_romance`) and **`Maya 2 Native`** for HI/Hinglish (`comedy`), removing `qwen3_tts` from default routing:
1. **History Reel:** Energetic narration + rapid list + deadpan comedic twist.
2. **Comedy Reel:** Fast Indian-English / Hinglish banter + awkward pause + global English foreign character line.
3. **Dark Romance Reel:** Deep baritone confrontation + velvety female internal monologue whisper.
4. **2-Speaker Skit Reel:** Rapid overlapping back-and-forth cold-open exchange.

Human ears pick the winning model and voice reference clips once; those winners are locked permanently into the studio library.

### 2.2 Per-Character Sharded Voice Casting Library
Organize locked voice profiles inside each genre's sharded asset library (`assets/library/<genre>/voices/<voice_id>/`) with a clean `5–10s` `reference.wav` (`48 kHz`), exact `reference_transcript.txt`, and `voice_profile.json` (`model_preference`, `clone_prompt_params`, `accent`, `register`, `default_wpm`, `usage_notes`):

* **Buried Timeline (`history`):**
  * **1 Permanent Signature Narrator:** Energetic, witty **neutral American** narrator (consistent across every episode so viewers immediately recognize the channel).
  * **Reusable Historical Archetype Voices:** Pompous royal, frantic officer, gruff general, sly diplomat, deadpan sailor, plus named recurring historical figures.
* **Zero Survival Skills (`comedy`):**
  * **Lead & Core Cast:** Expressive **Indian-English / Hinglish young-adult** energy.
  * **Foreign / Global Characters:** Dedicated authentic **global English accents/tones** cast via `VoxCPM2` whenever foreign characters appear (never fake/caricature accents).
* **Midnight Alibi (`dark_romance`):**
  * **ZERO Third-Person Narrator:** Never use an outside narrator explaining emotions or actions.
  * **Per-Series Locked Cast (`shows/dark_romance/series/<series_id>/cast/<char_id>/voice_profile.json`):** Every series casts a dedicated **deep, controlled baritone Male Lead** and a **sharp, velvety/expressive Female Lead** (accent and tone tailored to the series' world and chemistry), plus minor background archetypes (bartender, driver, security).
  * **First-Person Internal Monologue:** Hidden obsession, fear, and attraction are voiced by the **lead character's own voice** in a close-mic whisper register (`[INTERNAL MONOLOGUE]`).
  * **`S01E02+` `"Previously on..."` Recaps:** Assembled using **actual clipped dialogue lines from the previous episode's climax** over rising tension SFX (never an outside announcer).

---

## 3. Eliminating the Robotic "AI Voice" Feel (4 Pipeline Upgrades)

### 3.1 Thought-Chunk Synthesis (No More Isolated 1-Sentence Generation)
* **Hard Never-Do:** Never synthesize an episode as 150 disconnected single sentences—that forces every line into the same stiff "news-anchor" pitch drop.
* **Target Outcome:** Group consecutive lines by the same speaker into **2–4 sentence emotional thought-chunks (`8–18s`)** so momentum builds naturally across a setup and drops cleanly on the punchline.
* Slice word-accurate timestamps afterward using `faster-whisper`, keeping final displayed text strictly locked to `subtitle_text`.

### 3.2 Automated Kaggle Quality-Gate & Multi-Take Reroll
Inside the Kaggle TTS worker, validate every generated chunk *before* saving it as final:
* **WER Check against `subtitle_text`:** Catches slurred, skipped, or hallucinated words.
* **Spoken-Tag Glitch Detector:** Catches models accidentally pronouncing inline cues (e.g., saying the word `"laugh"` or `"sigh"` out loud).
* **Speaking Rate & Pitch Variance Check:** Flags flat, monotone, or abnormally rushed/dragged takes.
* **Auto-Reroll:** If a chunk fails any check, automatically regenerate up to **`2–3` retries** with an adjusted seed/temperature inside the same Kaggle run (preserving on-disk auto-resume for passing chunks).

### 3.3 Dual-Field `tts_text` vs. `subtitle_text` & Pronunciation Lexicon
Maintain a studio `pronunciation_lexicon.json` and separate what the TTS reads from what viewers read:
* **`subtitle_text`:** Canonical English or **Romanized Hinglish** (`"Rozhestvensky"`, `"Tsushima"`, `"Bhai, yeh kya scene hai?"`) used strictly for `.srt` export and any diegetic visual text.
* **`tts_text`:** Pronunciation-tuned text fed to the TTS engine—phonetic stress hints for tricky historical names (`"Roh-zhest-VEN-skee"`) and native Devanagari or phonetic spelling for Hindi words when routing to `VoxCPM2` / `Indic Parler-TTS` so Hinglish sounds 100% natural.

### 3.4 Acoustic Scene Perspective (FFmpeg Vocal Filters)
Stop placing every voice inside the same flat studio booth. Support lightweight FFmpeg acoustic presets per line:
* `clean_close` (default): Crisp narration / intimate indoor dialogue.
* `internal_thought`: Close-mic warmth + subtle `-18 dB` dreamy reverb tail for Dark Romance internal monologues so viewers instantly distinguish private thought from spoken dialogue.
* `radio_phone`: `300 Hz–3.4 kHz` bandpass + light static crackle for ship radios, walkie-talkies, and phone calls.
* `hall_outdoor`: Subtle `6–10%` spatial reverb for battlefields, throne rooms, or marble hallways.

---

## 4. Micro-Cut Audio Editing, J/L-Cuts & 3-Layer Soundstage

### 4.1 Dynamic Dead-Air Trimming & Pacing Rhythm
AI TTS naturally leaves robotic `450–800ms` silences between clauses. Automatically trim inter-clause silence based on explicit script beat tags:
* **Rapid list / escalating chaos (`[FAST LIST]`):** `60–120ms`
* **Standard conversational narration:** `160–240ms`
* **Intentional deadpan pause before a punchline (`[BEAT 0.4s]`):** `350–550ms`
* **Clean mid-roll ad breathers (`~3–4 min`, `~7–8 min`, never mid-sentence):** `1,000ms`
* **Anti-Click Hygiene:** Layer uniform subtle room tone (`-55 dBFS`) with `10–15ms` micro-crossfades across every cut so jump-cuts never pop or click.

### 4.2 J-Cuts & L-Cuts (Kill Turn-Based Stiffness)
Support **`120–250ms` audio/visual overlaps** in `scene.json`:
* **L-Cut:** Cut to Character B's shocked/deadpan reaction face `150–250ms` *before* Character A finishes a wild claim.
* **J-Cut:** Let incoming scene audio (footsteps, door slam, storm wind, radio static) bleed in `150–250ms` *before* the visual cut lands.

### 4.3 The 3-Layer Studio Soundstage (`48 kHz`, `-14 LUFS`, `-1.0 dBTP`)
1. **Layer 1 — World Ambience Bed (`-34 to -40 dBFS`):** Continuous low-level environment bed (rain on penthouse glass, wooden ship creak + ocean wind, college canteen hum) so voices sit inside a real space.
2. **Layer 2 — Action & Entity Foley (`-14 to -20 dBFS`):** Auto-layered from asset `associated_sfx` bindings (sailing ships, flying planes, war-room paper rustle) plus motion-synced whooshes, pops, heels on marble, and chat pings (`5 ms` pad + `5 ms` fade-in on `one_shot` trims).
3. **Layer 3 — Dynamic BGM & Musical Punctuation:** Sidechain-ducked cleanly under speech (`-18 dB` for phone-speaker clarity), **hard-cut dead silent** (`[BGM CUT]`) `150–250ms` right before major deadpan punchlines, and swelled into Dark Romance cliffhangers.

---

## 5. Spoken-Comedy & Genre Writing Craft (Write-for-the-Ear)

Formal written essays sound robotic out of any TTS engine. Every Checkpoint 1 `script.md` must be written for the ear:
* **Conversational Syntax:** Use contractions (`wasn't`, `they'd`, `didn't`), punchy clauses (`<= 14` words average in History/Comedy), rhetorical interruptions (`"Wait—hold on."`, `"Spoiler: it did not."`), and rule-of-three escalations (`normal fact -> absurd fact -> unhinged punchline`).
* **Inline Performance Tags:** Direct TTS prosody, trimming, and BGM directly from `script.md` using lightweight tags: `[ENERGETIC]`, `[DEADPAN]`, `[FAST LIST]`, `[WHISPER]`, `[INTERNAL MONOLOGUE]`, `[BEAT 0.4s]`, `[BGM CUT]`.
* **Anti-Sanitization & Monetization-Smart Profanity (Preserved Verbatim):**
  * Keep the **first `15s` strictly clean** of hard profanity.
  * After the opening minute / mid-episode, use natural profanity and unfiltered English/Hinglish slang where voice earns it (keep `script.md` and `tts_text` raw/unmasked).
  * Never use sanitized euphemisms (`"unalived"`, `"passed away"`).

---

## 6. Genre-Specific Format & Cadence Contracts

* **Buried Timeline (`history`):**
  * **Cadence:** Energetic friend telling a wild true story (`~165–185 wpm` bursts with sharp deadpan drops).
  * **Flexible Skit Cold Opens (`8–25s`):** Default to a snappy `12–25s` in-scene comedic mini-skit (`Dia 1.6B` or rapid character cuts) before the `2s` channel sting whenever a historical topic has an absurd human moment; drop to an `8–12s` punchy narrator hook fallback when a shock fact lands harder. First **`15s` strictly clean** of hard profanity.
* **Zero Survival Skills (`comedy`):**
  * **Dual Format Flexibility:** Allow **both** formats depending on the episode:
    1. **Storytime Lead + Acted Cutaway Skits** (like *RG Bucket List*) for chaotic personal/observational stories.
    2. **Pure Sitcom Ensemble Skits** (no narrator, purely characters interacting) for group banter episodes.
  * **Cadence:** Fast conversational banter, awkward dead-air beats, natural Hinglish/English code-switching.
* **Midnight Alibi (`dark_romance`):**
  * **Format:** Pure dialogue + First-Person Internal Monologue (zero third-person narrator); `3–4` acts with `1s` breathers around `~3–4 min` and `~7–8 min` and a sharp cliffhanger.
  * **Cadence:** Unhurried, intimate, low-register delivery (`~125–145 wpm`) with deliberate breathing room and tension pauses—**never** speed-trimmed like comedy.

---

## 7. Studio-Wide Caption & `.srt` Policy *(Supersedes Doc #1 Section 8)*

### 7.1 Zero Burned-In Dialogue Captions Everywhere
* **Studio Default (`studio_config.json`):** Set `burn_captions_16x9: false` and `burn_captions_9x16: false` across **all three channels** (`history`, `comedy`, `dark_romance`) so dialogue subtitles never clutter the frame or dilute atmosphere.
* **Intentional Diegetic & Visual Text Stays:** Story-serving art elements—year/location cards, map labels, Discord chat gag bubbles, phone texts, comic impact words, and `0–2s` visual hooks—remain rendered as part of the scene art.
* **Non-Mutating CLI Escape Hatch:** Keep an optional `--burn-captions` CLI export flag (never mutating `studio_config.json`) strictly for one-off exports to platforms like Instagram Reels/TikTok that lack native `.srt` upload support.

### 7.2 Per-Short Rebased `.srt` Export & Formatting Rules
* **Master + Per-Short `.srt` Files:** Automatically export `export_srt: true` for the `16:9` master **and** a dedicated time-rebased `.srt` for **every individual Short/Reel** (`<short_id>.en.srt`, starting cleanly at `00:00:00,000` and trimmed to the exact Short window) ready to attach in YouTube Studio.
* **Romanized Hinglish for Comedy:** Export *Zero Survival Skills* Hinglish `.srt` tracks in clean **Romanized Hinglish** (`"Bhai, yeh kya scene hai?"`) so both Indian and international viewers can read them effortlessly, while `tts_text` handles Devanagari/phonetic pronunciation under the hood.
* **Display-Only Profanity Masking in `.srt`:** Apply display-only masking on hard profanity (`f*ck`, `sh*t`, `b*tch`, `c*nt`, `a*shole`) inside `.srt` files to protect YouTube automated ad-suitability scans—**never** masking non-profane words like `blood`, `kill`, `murder`, `war`, or `dead`—while spoken audio remains raw after the clean `15s` intro.