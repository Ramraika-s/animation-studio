# Checkpoint 1 — Production Script Reference (Studio Engine v2)

Deliver a clean, human-readable, **write-for-the-ear** Markdown Production Script at **Checkpoint 1** (never dump raw `scene.json` at Checkpoint 1):

## Required Elements
1. **Production Header:** Category/channel (`@handle`), series/mini-story/episode (`<series_id> S01E01`, `mini_stories/<id>`, `Standalone`, or **`shorts_only`**), setting/`world_tag`, resolved language (`en`/`hi`/`hinglish`), caption policy (**`burn_captions_16x9: false`, `burn_captions_9x16: false`**, master + per-Short time-rebased `.srt` exported; Romanized Hinglish for Comedy), lip-sync mode (`"expression_swaps"` default for Dark Romance; `rhubarb_mouth_flaps` for History/Comedy), runtime/word target (`comedy`: `9–13 min` / `~1,450–2,100w`; `history`: `10–15 min` / `~1,600–2,400w`; `dark_romance`: `9–12 min` / `~1,250–1,800w`), and planned `2–4` native `9:16` Shorts (`45–58s` default, up to **`120s` / `2:00` max**).
2. **Asset Reuse vs. New Assets Needed:** Reused cast/props/vehicles/locations from `assets/library/<genre>/catalog_router.json` & `assets/assets_index.json` (note Comedy `reusable_as_cameo: true` cross-reuse & Dark Romance `wardrobe_catalog.json` layers), new assets needing **universal Checkpoint 2** Contact Sheets (`>= 15%` Alpha Edge-Clip pre-flight), BGM moods (`assets/audio/bgm/`), and entity-linked `associated_sfx` / `assets/audio/sfx/` cues.
3. **Previously On...** *(Serialized `S01E02+` only — Dark Romance uses `~15s` **clipped dialogue** from the prior climax over rising SFX, zero third-person narrator).*
4. **Cold Open -> Intro Sting:**
   - **History:** `8–25s` (`12–25s` comedic mini-skit default via `Dia 1.6B`/rapid cuts, or `8–12s` punchy hook fallback) -> `2s` sting.
   - **Comedy:** `8s` cold open -> `2s` sting.
   - **Dark Romance:** `8–10s` in-medias-res flash-forward -> `2s` sting -> `SerifTimeCard`.
   - **All Channels:** First **`15s` strictly clean** of hard profanity; raw natural voice/slang preserved after opening minute (display-only masking in `.srt`).
5. **Escalating Acts / Chapters (`comedy`: 4–6 acts | `history`: 4–6 chapters | `dark_romance`: 3–4 acts):**
   - Ear-first spoken syntax (contractions, punchy clauses `<= 14w` avg in History/Comedy, rhetorical interruptions, rule-of-three escalations) + inline tags (`[ENERGETIC]`, `[DEADPAN]`, `[FAST LIST]`, `[WHISPER]`, `[INTERNAL MONOLOGUE]`, `[BEAT 0.4s]`, `[BGM CUT]`).
   - Include `[FRAMING]`, `[VISUAL INTENT]`, `[BGM]`/`[SFX]`, `[PERSPECTIVE: clean_close|internal_thought|radio_phone|hall_outdoor]`, and `[VISUAL BEAT / GAG / MAP / STATE_OVERLAY]` cues respecting genre ceilings (`<= 5000 ms` History/Comedy `16:9`, `<= 7500 ms` active `tension_hold` Dark Romance `16:9`, `1200–2500 ms` Comedy `deadpan_hold`).
   - Natural **`1s` mid-roll breathers** around `~3–4 min` and `~7–8 min` (never mid-sentence).
6. **Standalone Shorts Windows (`2–4` Shorts, `45–58s` default, up to `120s` / `2:00` max):** Mark `[SHORT #1–#4 START/END]`, `0–2s` hook, ending style (`payoff_cut` | `seamless_loop`), `9:16` framing (`active_speaker` / `vertical_split_screen` / `dramatic_pan` / eye-strip / tall `d3-geo` re-projection), `<= 3500 ms` History/Comedy or `<= 4000 ms` Dark Romance shifts, and clean shot/sentence boundary payoff (`0` overflow).
7. **Thumbnail Concepts (`3` variants):** Clamped **`3–5` word** hooks + real hero visual pairing for `dramatic_closeup`, `versus_split`, and `hook_reaction`.
8. **Final Act Payoff / Cliffhanger & Outro (`10s` End Screen)** -> set `pipeline_state.json` to `"checkpoint1_script_pending"` and **STOP for user approval**.
