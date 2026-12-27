# Checkpoint 1 — Production Script Template

Use this exact Markdown structure for every **Checkpoint 1** deliverable (never dump raw JSON at Checkpoint 1).

```markdown
# Episode Script — <Episode Title>

## Production Header
- **Category / Channel:** `<comedy|history|dark_romance>` — `<Channel Name>` (`<@handle>`)
- **Series / Episode:** `<series_id> S01E01` (or `Standalone`)
- **Setting / World:** `<anywhere in the world or fictional world — never force an Indian setting>`
- **Resolved Language:** `<en|hi|hinglish>` (config default or ad-hoc override)
- **Burned Captions (`16:9` / `9:16`):** `<true|false>` / `<true|false>` (`.srt` exported: `true`)
- **Lip-Sync Mode:** `<rhubarb_mouth_flaps|motion_comic_cuts|mouth_flaps>`
- **Target Duration:** `<comedy: 9–13 min (~1,450–2,100w) | history: 10–15 min (~1,600–2,400w) | dark_romance: 9–12 min (~1,250–1,800w)>` + **`2–4` native `9:16` Shorts (`30–60s`)**

## Asset Reuse vs. New Assets Needed
- **Reused Characters / Locations / Props:** `<list from assets/assets_index.json>`
- **New Assets Requiring Creation:** `<list; flag Checkpoint 2 Contact Sheets if dark_romance>`
- **Selected BGM Moods (`assets/audio/bgm/`):** `<mood(s)>`
- **Selected SFX Buckets (`assets/audio/sfx/`):** `<comedy|history|drama|general cues>`

## Previously On... *(Serialized `S01E02+` Only — ~15s)*
> Generated via `buildPreviouslyOnContext()` from `story_bible.json`. Omit for standalone or `S01E01`.

## Cold Open (`0:00–0:08`) -> Intro Sting (`0:08–0:10`)
- **[FRAMING]:** `<shot type + camera move>`
- **[BGM]:** `<mood / track>` | **[SFX]:** `<cue>`
- **SPEAKER `[EMOTION]`:** "Dialogue line..."
- **[VISUAL GAG / BEAT]:** `<non-literal visual action or reveal>`

## Act / Chapter 1 — <Title> (`<location_id>`, `<day|night|rain>`)
- **[SHORT #1 START — `<9:16 strategy: active_speaker|vertical_split_screen|dramatic_pan>`]**
- **[FRAMING]:** `<wide / medium / close-up / insert / whip-cut>` (`>= 3–5` shifts/min)
- **SPEAKER `[EMOTION]`:** "Dialogue line..." `[SFX: <tag>]`
- **[VISUAL GAG / MAP ACTION]:** `<specific motion, prop, or SVG map transition>`
- **[SHORT #1 END]**

## [MID-ROLL BREATHER — 1s natural transition ~3–4 min]
> Clean end-of-act/chapter pause for YouTube mid-roll ad placement (never cut mid-sentence).

## Acts / Chapters 2–N *(Comedy: 4–6 acts | History: 4–6 chapters | Dark Romance: 3–4 acts)*
- Continue escalating beats, callbacks, map progressions, and `[SHORT #2–#4 START/END]` markers (`30–60s` each).

## [MID-ROLL BREATHER — 1s natural transition ~7–8 min]
> Clean end-of-act/chapter pause for YouTube mid-roll ad placement (never cut mid-sentence).

## Final Act / Payoff & Outro (`-0:10` End Screen)
- **Hook / Cliffhanger / Callback:** `<closing beat>`
- **Outro End Screen (`10s`):** `<brand_profile outro sting>`
```

## Pre-Stop Self-Check
1. Confirm script hits category target duration/word range (`comedy` 9–13 min, `history` 10–15 min, `dark_romance` 9–12 min) and leaves settings unrestricted (no forced Indian setting).
2. Confirm `2–4` standalone `9:16` Shorts markers (`30–60s` each) and natural **1-second mid-roll breathers** around **~3–4 min** and **~7–8 min**.
3. Verify caption burn-in flags match `studio_config.json` (especially `comedy`: OFF for all languages).
4. Confirm every cited BGM mood and SFX cue exists in `assets/audio/audio_library.json` (flag any genuinely missing niche cue for on-demand Cloud Audio Forge).
5. Update `pipeline_state.json` to `"checkpoint1_script_pending"` and stop for user approval.
