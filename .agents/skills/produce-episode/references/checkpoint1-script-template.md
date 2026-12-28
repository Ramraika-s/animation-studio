# Checkpoint 1 — Production Script Reference

Deliver a clean, human-readable Markdown Production Script at **Checkpoint 1** (never dump raw `scene.json` at Checkpoint 1). Adapt formatting freely as long as every essential decision is unmistakable before approval:

## Required Elements
1. **Production Header:** Category/channel (`@handle`), series/episode (`<series_id> S01E01` or `Standalone`), setting/world (unrestricted — never force an Indian setting), resolved language (`en`/`hi`/`hinglish`), resolved caption burn-in flags (`16:9` / `9:16`, `.srt` exported: `true`) matching `studio_config.json`, lip-sync mode, target duration/word range (`comedy`: `9–13 min`, `~1,450–2,100w`; `history`: `10–15 min`, `~1,600–2,400w`; `dark_romance`: `9–12 min`, `~1,250–1,800w`), and planned `2–4` native `9:16` Shorts (`30–60s` each).
2. **Asset Reuse vs. New Assets Needed:** Reused cast/locations/props from `assets/assets_index.json`, new assets needed (flagging Checkpoint 2 Contact Sheets for `dark_romance`), selected BGM moods (`assets/audio/bgm/`), and SFX cues (`assets/audio/sfx/`). Confirm every cited BGM/SFX cue exists in `assets/audio/audio_library.json` (flag any genuinely missing niche cue for on-demand Cloud Audio Forge).
3. **Previously On...** *(Serialized `S01E02+` only — `~15s` generated via `buildPreviouslyOnContext()` from `story_bible.json`; omit for standalone or `S01E01`).*
4. **Cold Open (`0:00–0:08`) -> Intro Sting (`0:08–0:10`):** Immediate visual/verbal hook with zero hard profanity in the first `15s` (keep raw natural profanity/voice intact after the opening minute).
5. **Escalating Acts / Chapters (`comedy`: 4–6 acts | `history`: 4–6 chapters | `dark_romance`: 3–4 acts):**
   - Clear `[FRAMING]` (`>= 3–5` shifts/min), `[BGM]`/`[SFX]`, `SPEAKER [EMOTION]`, and `[VISUAL BEAT / GAG / MAP ACTION]` notes so every `<= 5.0s` (`16:9`) / `<= 3.5s` (`9:16`) beat has concrete visual life.
   - Natural **1-second mid-roll breathers** around **`~3–4 min`** and **`~7–8 min`** (clean end-of-act/chapter pauses for YouTube mid-roll placement; never cut mid-sentence).
6. **Standalone Shorts Windows (`2–4` Shorts, `30–60s` each):**
   - Mark `[SHORT #1–#4 START/END]` with `0–2s` hook, `9:16` framing strategy (`active_speaker` / `vertical_split_screen` / `dramatic_pan`), planned `<= 3.5s` visual beat refreshes, and crisp boundary payoff (pickup lines or bespoke Short cuts allowed when needed).
7. **Thumbnail Concepts (`3` variants):** Clamped **3–5 word** hooks + real hero visual pairing for `dramatic_closeup`, `versus_split`, and `hook_reaction` (never full-title dumps).
8. **Final Act Payoff / Cliffhanger & Outro (`10s` End Screen)** -> set `pipeline_state.json` to `"checkpoint1_script_pending"` and **STOP for user approval**.
