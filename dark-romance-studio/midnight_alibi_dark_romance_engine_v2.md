# 04 — Midnight Alibi (`dark_romance`) Cinematic Manhwa Engine v2

**Status:** Locked Blueprint (Ready for Engineering Implementation)  
**Scope:** `dark_romance` (`Midnight Alibi`) ONLY — strict single-genre isolation.  
**Core Philosophy:** **Quality over speed** (run Antigravity `Nano Banana 3` for Hero Cast + Key Props as native RGBA PNGs normalized to `1000px` height at `y=1000` with `prompts.json` persisted / max 3 concurrent calls / fail-fast resume on `429`; Free Kaggle `GPU T4 x2` via zero-touch API with `10-minute` queue stall watchdog for bulk scenes via `cagliostrolab/animagine-xl-4.0` from `shivamramraika/animagine-xl-4-weights` at `28` steps / `Euler a` / `CFG 5.0` and TTS via `VoxCPM2` + `Maya 2 Native`; local Fedora for `faster-whisper` alignment/`.srt`, Alpha-BBox normalization, scrubbing, QA Contact Sheets, and Remotion rendering). Every rule below defines **Target Outcomes + Hard Never-Dos** while leaving implementation freedom open.

---

## 1. Visual Art Bible & Manhwa Craft Benchmarks

*Midnight Alibi* delivers **sleek, high-budget Korean Manhwa / Webtoon drama** with cinematic noir lighting and zero cartoon bleed.

### 1.1 Visual Craft Benchmarks (Lighting, Linework & Framing Only)
Used strictly as **lighting, linework, and camera-grammar benchmarks**—never copying character designs or storylines:
- ***Purple Hyacinth*:** Moody noir atmosphere, rain-slicked midnight streets, glowing crimson/amber rim lights cutting through deep obsidian shadows, smoke/fog layers, and characters lit naturally by their room.
- ***The Mafia Nanny*:** Razor-sharp digital ink linework, immaculate modern luxury tailoring (structured suits, evening gowns, sleek penthouses), crisp facial symmetry, and high-contrast cinematic framing.
- ***Tears on a Withered Flower*:** Unhurried romantic tension, luminous shadowed eyes, lush close-up portrait framing, and warm-vs-cold atmospheric contrast.
- ***Olgami / Trapped*:** Predatory psychological tension, looming proximity framing, narrow horizontal eye-strips during threats/internal panic, and sudden tone shifts.
- ***Dreaming Freedom*:** Stark noir lighting shifts pierced by red accents or phone-screen glow, and claustrophobic internal-monologue panel cuts.
- ***Betrayal of Dignity*:** High-stakes two-character CG interaction staging (wrist grabs, looming over-the-shoulder angles, tilted chins, dramatic shadow play).

### 1.2 Channel Packaging & Hard Never-Dos
- **`brand_profile` Anchors:** Obsidian (`#070709`), Deep Crimson (`#8B1E2D`), Ivory (`#F2F4F7`), `Playfair Display` / `Plus Jakarta Sans` (Hindi/Devanagari: `Rozha One` / `Noto Sans Devanagari`), `8–10s` cold open → `2s` sting, `mid_video_cta: none`, `10s` outro, `9:16`-only watermark.
- **Hard Never-Dos:**
  - **NEVER** render generic cartoon circle-head puppets, crude geometric figures, bordered placeholder boxes, or flat `#1C2522` voids anywhere in episodes or thumbnails.
  - **NEVER** use snappy cartoon squash-and-stretch, bouncy pop-ins, or goofy comedy whooshes.
  - **NEVER** paste brightly lit cutouts onto dark rooms without matching scene relighting and atmospheric depth.

---

## 2. Three-Tier Visual Shot Grammar

Direct episodes across three complementary visual tiers so `20–25 min` Series Mode dramas feel cinematic rather than repetitive:

### Tier 1 — Multi-Plane 2.5D Acting (~50% of Shots)
- Characters drawn from expanded Character Bibles (`8+` expressions + **bust close-ups + `4–6` dramatic poses** such as `leaning_wall`, `holding_whiskey`, `looking_over_shoulder`, `hand_in_pocket`, `collar_adjust`).
- Staged inside real **3-plane parallax locations** (`background: 0.30x`, `midground: 0.60x`, `foreground: 1.45x` — curtains, rain-streaked glass, marble railings, bar counters) with **speaker spotlighting / non-speaker dimming**, `facing === "left"` horizontal mirroring, and slow rack-focus blurs.
- Atmospheric particles (rain streaks, drifting dust, fireplace embers, cigarette smoke, glass reflections) pass **both behind and in front of** characters to ground them inside the room.

### Tier 2 — Full-Scene Unified CG Interaction Plates (~30% of Shots)
- Whenever two characters share physical proximity or touch (grabbing a wrist, stepping into personal space, whispering beside an ear, pinning against a doorframe, handing over a burner phone or dossier), **never fake it with two floating cutouts**.
- Forge a single unified full-bleed **CG Interaction Plate** anchored to both leads' `master_reference.png` via **`cagliostrolab/animagine-xl-4.0`** (`CreativeML-Open-RAIL++-M`) / **`Nano Banana 3`** **forged directly in full cinematic scene lighting**, gated by Checkpoint 2 Contact Sheet approval.

### Tier 3 — Selective `24 fps` Smooth Cinema I2V / FLF2V Hero Shots (~15–20% of Shots)
- *Midnight Alibi* uses **smooth `24 fps` restrained cinema motion** via **`Wan 2.1 / 2.2`** or **`LTX-Video`** (`Apache-2.0`) on **Free Kaggle `GPU T4 x2`** for `2–4s` slow-burn hero beats: hair shifting in night wind, rain tracing down window glass as eyes flick up, a slow turn over the shoulder, fingers tilting a chin, or headlights sweeping across a dark room.
- Motion must stay deliberate and subtle (zero chaotic AI morphing), with mandatory Checkpoint 2 visual sign-off.

---

## 3. Wide, Append-Only Layered Wardrobe System

Leads change outfits naturally across a `10–12` episode season (galas, rainstorms, boardrooms, late-night apartments)—**no `2–4` outfit cap**.

### 3.1 8-Layer Z-Stack per Character Pose
Stored under `shows/dark_romance/series/<series_id>/cast/<char_id>/wardrobe/` and indexed in sharded `wardrobe_catalog.json` files (with descriptors: `fabric`, `color_hex`, `silhouette`, `formality`, `era_world`):
1. `hair_back` *(long hair flowing behind shoulders/collar)*
2. `base_body` *(locked silhouette, skin, neck, hands)*
3. `inner_garment` *(dress, silk slip, dress shirt, turtleneck, gown)*
4. `outerwear` *(toggleable blazer, trench coat, fur stole, leather jacket — allows taking a coat off indoors mid-scene)*
5. `head_expression` *(8+ painted expressions seamlessly matched to jaw/neck)*
6. `hair_front` *(bangs and framing strands falling over eyes/collar)*
7. `accessories_and_props` *(chokers, earrings, glasses, wine glass, burner phone, dossier, dagger)*
8. `state_overlay` *(dynamic physical & emotional state layers — see Section 3.3)*

### 3.2 Inpaint-First Neutral-Key Forging + Remotion Scene Relighting
- **Zero Paper-Doll Misalignment:** Forge every new garment *directly onto* the locked `base_body` + `master_reference.png` via `Nano Banana 3` so collars, shoulders, and fabric drapes fit naturally, then extract toggleable layers (`outerwear`, `hair_front`, `accessories`, `state_overlay`).
- **Neutral-Key Lighting for Maximum Reuse:** Forge all modular wardrobe sprite sheets under **clean neutral studio lighting**. Every Location Bible declares a `lighting_profile` (key light direction, color temperature, shadow tint), and Remotion applies directional rim-light glow and ambient color wash in real time—allowing one forged outfit to work seamlessly across 10 different lighting moods. *(Full-scene Tier 2 CG Plates are forged directly in full scene lighting.)*
- **Cross-Series Reusable Wardrobe Blueprints:** Store successful outfit design prompts and silhouette templates in `assets/library/dark_romance/wardrobe_blueprints/` so future series can spin up high-fashion wardrobes rapidly while keeping Lead faces 100% isolated per series.

### 3.3 Dynamic Physical & Emotional `state_overlay` Layers
Every Lead's layered sheet standard includes toggleable `state_overlay` plates:
- `wet_rain` *(rain-drenched hair/fabric sheen and water droplets)*
- `disheveled_collar_hair` *(loosened tie/collar, tousled hair)*
- `glistening_tears` *(subtle tear tracks / luminous wet eyes)*
- `subtle_blush` *(warm cheek/ear flush)*
- `obsessive_eye_shadow` *(classic manhwa dark cast shadow across the upper eyes during threats, jealousy, or possessiveness)*

---

## 4. Facial Acting, Cinema Camera & Audio-Reactive Lighting

### 4.1 Facial Dialogue Mode (`"expression_swaps"` Default)
- **Default Mode:** **`"expression_swaps"` + Subtle Micro-Acting** (`"motion_comic_cuts"` retained as an accepted backward-compatible alias) — smooth `150–250ms` crossfades between approved painted expressions (`guarded`, `smirk`, `possessive`, `vulnerable`, `furious`, `shocked`, `whisper`) paired with slow breathing drift, subtle eye-glint/blinks, and camera focus pulls.
- **Zero Mouth Overlays:** Keep all cartoon mouth overlays disabled on Dark Romance so painted manhwa realism is never broken; drive subtle speaking presence strictly with painted expression swaps and `faster-whisper` speech-interval cadence.

### 4.2 Manhwa Eye-Strip & Split-Panel Cut-Ins
- Support tight horizontal/diagonal **manhwa eye-strip and panel-cut inserts** focusing strictly on narrowing eyes, a guarded smirk, or a clenched hand during whispered threats and **First-Person Internal Monologues**.
- In `9:16` `vertical_split_screen`, use eye-level `objectFit: "cover"` (`objectPosition: "50% 18%"` / configurable `focal_point`) with faces strictly inside the `9:16` safe zone.

### 4.3 Audio-Reactive Cinema Lighting Beats
Wire lightweight lighting/camera cues directly to `sfx/drama/` timestamps in Remotion:
- **Thunder Flash Reveal:** `3–4` frames of cool white lightning illumination synced to thunder SFX, briefly revealing a hidden silhouette behind glass or curtains.
- **Heartbeat Micro-Pulse:** Subtle `1.00 → 1.014 → 1.00` camera pulse + crimson vignette breathe synced to `heartbeat_thump` SFX during intense proximity shots.
- **Phone-Glow Face Light:** Cold cyan screen-light spill across a character's face whenever `MidnightPhoneOverlay` lights up in a dark room.

### 4.4 Pacing Calibration (`16:9` Slow-Burn vs. `9:16` Shorts)
- **`16:9` Long-Form:** Allow intentional slow-burn **`beat_type: "tension_hold"`** shots up to **`7500 ms` (`7.5s`)** (strictly requiring active parallax drift, rain/dust particles, focus pulls, or an expression crossfade—never a frozen still).
- **`9:16` Shorts:** Keep visual beats tighter at **`<= 4000 ms` (`4.0s`)** using manhwa eye-strips, panel cuts, and dramatic zooms so vertical scrollers stay locked in.

---

## 5. Extensible Diegetic Overlay Registry & Subtitles

Implement a modular **Diegetic Overlay Registry (`packages/renderer/src/overlays/dark_romance/registry.ts`)** so new templates plug in dynamically without rewriting the core renderer:
- **`MidnightPhoneOverlay`:** Encrypted texts, `"UNKNOWN NUMBER — 02:14 AM"` incoming calls, typing bubbles, read-receipt dread.
- **`SecurityCamHud`:** Grainy CCTV hallway/elevator feeds with blinking REC dot & timestamp.
- **`DossierRevealOverlay`:** Surveillance photos, redacted files, handwritten notes sliding onto a dark desk.
- **`SerifTimeCard`:** Restrained `Playfair Display` crimson/ivory time-stamps (`"THREE NIGHTS EARLIER"`, `"SEVEN DAYS EARLIER"`).
- **Zero Burned-In Dialogue Captions (Per Doc #2 Section 7):** `burn_captions_16x9: false`, `burn_captions_9x16: false`. Deliver dialogue exclusively via script-locked `.srt` files (`16:9` master + per-Short time-rebased `.srt`) with display-only hard-profanity masking (`f*ck`, `sh*t`).

---

## 6. Series Lead Isolation, Mini-Stories & Shared World-Tagged Pool

### 6.1 Series & Mini-Story Structure
- **Primary Format (`10–12` Ep Serialized Seasons):** Stored in `shows/dark_romance/series/<series_id>/season_XX/ep_XX/`.
- **Optional Mini-Stories (`1–3` Part Specials):** Stored in `shows/dark_romance/mini_stories/<story_id>/` using the **exact same `cast/` + `story_bible.json` schema** so viral mini-stories can be promoted directly into full Season 1 runs without rebuilding any character or voice asset.
- **Strict Lead Isolation:** Main Leads live strictly inside their own series/mini-story `cast/<char_id>/` folder (faces, layered wardrobes, and locked Doc #2 `voice_profile.json` never leak into other series as extras).

### 6.2 Shared Sharded Noir Library & World-Tag Isolation
- Shared locations, luxury/noir props, minor background archetypes (`bodyguard`, `bartender`, `driver`, `gala_guest`), and `associated_sfx` live under `assets/library/dark_romance/` sharded at **`<= 25` entries per shard** (`catalog_router.json` + local `manifest.json` with visual descriptors and commercial license sidecar).
- **World-Tag Isolation:** Every shared asset declares a `world_tag` (`modern_noir`, `mafia_luxury`, `gothic_manor`, `historical_court`, plus extensible custom tags). `verify:scene` automatically blocks cross-era mismatches (e.g., no modern smartphone or SUV leaking into a `gothic_manor` scene).

---

## 7. Automated Continuity Gate, Story Contracts & Clean-Export Hygiene

### 7.1 Automated Visual Continuity Gate (`continuity_state`)
- `story_bible.json` tracks per-character `continuity_state`: `active_wardrobe_id`, `outerwear_on`, `hair_state` (`up` / `down` / `wet` / `messy`), `marks_or_injuries`, and `held_prop`.
- `verify:scene` enforces continuity across continuous scenes and flags accidental jumps (e.g., wearing a trench coat in a bedroom right after removing it at the door) unless an explicit scene or time break is declared.

### 7.2 Preserved Narrative, Audio & Monetization Contracts
- **POV & Voice (Per Doc #2):** **Zero third-person narrator.** Dialogue-First + **First-Person Internal Monologue** (lead's own voice with `internal_thought` close-mic filter). `S01E02+` opens with `~15s` clipped-dialogue `"Previously on..."` (`buildPreviouslyOnContext()`).
- **Episode 1 Cold Open & Structure (Series Mode):** `20–25 min` multi-episode `16:9` Series Mode (`4–12` episodes/season, `4–8` chapters/episode); Ep 1 opens with an `8–10s` in-medias-res flash-forward hook → `2s` sting → `SerifTimeCard`; **3–4 acts** with `1s` mid-roll breathers; razor-sharp smash-to-black cliffhanger.
- **Unapologetic Adult Drama & Monetization-Smart Profanity:** *Haunting Adeline*-level adult drama (obsession, stalker/cat-and-mouse, possessiveness, blackmail/leverage, power imbalance, blurred lines, fade-to-black heat—no bans beyond YouTube hard lines). First `15s` strictly clean of hard profanity; raw audio after opening minute; display-only `.srt` masking.
- **Audio Pools:** `assets/audio/sfx/drama/` + `dark_tension` / `romantic_melancholy` / `betrayal_cliffhanger` BGM, `48 kHz` / `-14 LUFS` / `-1.0 dBTP`.
- **Checkpoint 2 & Clean-Export Hygiene:** Universal Checkpoint 2 Contact Sheet approval + `>= 15%` Alpha Edge-Clip pre-flight required for all newly forged raster/video assets; only `"approved"` slots enter `scene.json`; sync `story_bible.json` & `location_bible.json` on `rendered`. Strip all PNG metadata/C2PA (`caBX`) chunks post-forge, wipe container/encoder tags (`Made with Remotion`, `comment`, `Lavf`, `Lavc`) and H.264 x264 SEI NALs (`-bsf:v filter_units=remove_types=6`) on final MP4/thumbnails, and pass the Doc #5 automated `npm run verify:exports` leak-check gate. *(Full engineering spec in **Doc #5: `shorts_clean_export_hygiene_visual_qa_v2.md`**.)*