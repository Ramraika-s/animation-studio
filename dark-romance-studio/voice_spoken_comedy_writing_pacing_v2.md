# 02 — Voice, Spoken-Comedy Writing & Pacing Engine v2

**Status:** Locked Blueprint — **Synced to `studio_config.json` & Phase 4 Stage B**

**Scope:** `Midnight Alibi` (`dark_romance`) audio, voice, writing, and subtitle architecture.

**Cross-Doc Sync Notice:** Locked v3 Voice Architecture (`VoxCPM2` for English `en`, `Maya 2 Native` for Hindi/Hinglish `hi`/`hinglish` w/ 1-line `CC-BY-4.0` Kyutai Mimi credit, local `faster-whisper` for word-level alignment and `.srt` only). Section 7 (`Zero Burned-In Dialogue Captions Everywhere`) is authoritative.

**Core Philosophy:** **Quality over speed** (run Voice/TTS on free **Kaggle `GPU T4 x2`** via zero-touch API with 10-minute queue stall watchdog; never compromise vocal authenticity or emotional tension). Every rule below defines **Target Outcomes + Hard Never-Dos** while leaving implementation freedom open to the best engineering solution.

---

## 1. Final Locked Commercial-Safe Kaggle TTS Stack (100% Free)

All primary voice engines run on free **Kaggle `GPU T4 x2`** GPUs (`1×` weekly quota clock; shard single-model batches on `cuda:0`+`cuda:1`; `5400s` cutoff; 10-minute queue stall watchdog; 80% weekly quota guard) under commercial-safe licenses.

| Model | License | Primary Studio Role | Key Capabilities |
| :--- | :--- | :--- | :--- |
| **`VoxCPM2` (`openbmb/VoxCPM2`, 2B)** | `Apache-2.0` | **Primary English (`en`)** | Loaded from Private Kaggle Dataset `shivamramraika/voxcpm2-weights`. Native **`48 kHz`** output; **Controllable Voice Cloning** (`narrator_prime`, `authority_elder`, `denoise=False`, `cfg_value` `1.5–1.8`, `inference_timesteps=15`, `retry_badcase=True`). |
| **`Maya 2 Native` (`maya-research/maya2-native`)** | `Apache-2.0` weights + `CC-BY-4.0` Mimi codec | **Primary Hindi / Hinglish (`hi` / `hinglish`)** | Loaded from Private Kaggle Dataset `shivamramraika/maya2-native-weights`. `24 kHz` -> resampled to `48 kHz`; spoken-word text normalization (numbers, dates, symbols, currencies like `₹500`, URLs), and automatic 1-line `CC-BY-4.0` Kyutai Mimi codec credit in YouTube descriptions when used. |

### 1.1 Explicitly Banned Models (Hard Never-Do)
* **HARD BANNED:** `Fish Audio S2-Pro`, `VibeVoice`, `Higgs TTS 3`, `XTTS-v2`, `Voxtral` (`CC BY-NC`), `Dia2` (research/educational card restriction), `MMS-TTS`, `edge-tts`, `Kokoro-82M`, `bria-rmbg`, and **`Chatterbox`** (`MIT`, retired Aug 2026, irreversible PerTh audio watermark).

---

## 2. Locked Voice Casting Library

### 2.1 Sharded Voice Casting Library (`assets/library/dark_romance/voices/<voice_id>/`)
Organize locked voice profiles with a clean `5–10s` `reference.wav` (`48 kHz`), exact `reference_transcript.txt`, and `voice_profile.json` (`model_preference`, `clone_prompt_params`, `accent`, `register`, `default_wpm`, `usage_notes`):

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
* **`tts_text`:** Pronunciation-tuned text fed to the TTS engine—phonetic stress hints for tricky historical names (`"Roh-zhest-VEN-skee"`) and native Devanagari or phonetic spelling for Hindi words when routing to `VoxCPM2` / `Maya 2 Native` so Hinglish sounds 100% natural.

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

* **Midnight Alibi (`dark_romance`):**
  * **Format:** Pure dialogue + First-Person Internal Monologue (zero third-person narrator); `3–4` acts with `1s` breathers and a sharp cliffhanger in `20–25 min` Series Mode.
  * **Cadence:** Unhurried, intimate, low-register delivery (`~125–145 wpm`) with deliberate breathing room and tension pauses—**never** speed-trimmed.

---

## 7. Studio-Wide Caption & `.srt` Policy *(Authoritative)*

### 7.1 Zero Burned-In Dialogue Captions Everywhere
* **Studio Default (`studio_config.json`):** Set `burn_captions_16x9: false` and `burn_captions_9x16: false` so dialogue subtitles never clutter the frame or dilute atmosphere.
* **Intentional Diegetic & Visual Text Stays:** Story-serving art elements—year/location cards, map labels, Discord chat gag bubbles, phone texts, comic impact words, and `0–2s` visual hooks—remain rendered as part of the scene art.
* **Non-Mutating CLI Escape Hatch:** Keep an optional `--burn-captions` CLI export flag (never mutating `studio_config.json`) strictly for one-off exports to platforms like Instagram Reels/TikTok that lack native `.srt` upload support.

### 7.2 Per-Short Rebased `.srt` Export & Formatting Rules
* **Master + Per-Short `.srt` Files:** Automatically export `export_srt: true` for the `16:9` master **and** a dedicated time-rebased `.srt` for **every individual Short/Reel** (`<short_id>.en.srt`, starting cleanly at `00:00:00,000` and trimmed to the exact Short window) ready to attach in YouTube Studio.
* **Romanized Hinglish (`hi`/`hinglish`):** Export Hinglish `.srt` tracks in clean **Romanized Hinglish** so viewers can read them effortlessly, while `tts_text` handles Devanagari/phonetic pronunciation under the hood.
* **Display-Only Profanity Masking in `.srt`:** Apply display-only masking on hard profanity (`f*ck`, `sh*t`, `b*tch`, `c*nt`, `a*shole`) inside `.srt` files to protect YouTube automated ad-suitability scans—**never** masking non-profane words like `blood`, `kill`, `murder`, `war`, or `dead`—while spoken audio remains raw after the clean `15s` intro.