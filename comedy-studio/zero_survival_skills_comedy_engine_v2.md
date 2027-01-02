# 03 — Zero Survival Skills (`comedy`) Visual, Rig & Gag Engine v2

**Status:** Locked Blueprint (Ready for Engineering Implementation)  
**Scope:** `comedy` (`Zero Survival Skills`) ONLY — strict single-genre isolation.  
**Core Philosophy:** **Quality over speed** (run Antigravity `Nano Banana 3` for Hero Cast + Key Props as native RGBA PNGs normalized to `1000px` height at `y=1000` with `prompts.json` persisted / max 3 concurrent calls / fail-fast resume on `429`; Free Kaggle `GPU T4 x2` via zero-touch API with `10-minute` queue stall watchdog for bulk scenes via `cagliostrolab/animagine-xl-4.0` from `shivamramraika/animagine-xl-4-weights` at `28` steps / `Euler a` / `CFG 5.0` and TTS via `Maya 2 Native` + `VoxCPM2`; local Fedora for `faster-whisper` alignment/`.srt`, Alpha-BBox normalization, scrubbing, QA Contact Sheets, and Remotion rendering). Every rule below defines **Target Outcomes + Hard Never-Dos** while leaving implementation freedom open to the best engineering solution.

---

## 1. Visual Art Bible & Distinct Channel Identity

*Zero Survival Skills* must look unmistakably like its own flagship comedy channel—bold, modern, snappy flat-cartoon energy with zero visual bleed.

### 1.1 Signature Style: Bold Snappy Flat-Cartoon
- **Inspiration & Originality:** Bold, snappy flat-cartoon style leaning toward *NOT YOUR TYPE* / *TheOdd1sOut* (cleaner, punchier shapes than *Domics*), with original proportions and palette so it reads instantly as *Zero Survival Skills*.
- **Character Proportions & Silhouette:** Taller, expressive modern cartoon proportions (`~1:3` to `1:3.5` head-to-body), crisp contemporary silhouettes (hoodies, college tees, glasses, messy hair, everyday Indian & global casual wear).
- **Signature *Zero Survival Skills* Palette & Ink:**
  - **Character Body Base:** Soft off-white / warm-cream flat fill (`#FBF9F6`), minimal or zero cross-hatching.
  - **Character Outline Ink:** Thick, uniform dark charcoal outlines (`#1E1B1B`).
  - **Channel Packaging Anchors (`brand_profile`):** Crimson Accent (`#9E3E3F` — signature hoodie/accent on Series Leads), Deep Charcoal (`#221D1D`), Soft Off-White (`#EFE3E3`), display typography (`Bangers` / `Fredoka` / `Baloo 2`).
- **Visual Hierarchy Rule (Characters Pop Off the Room):**
  - **Rooms & Environments:** Use **softer, lower-contrast flat/pastel fills** and slightly thinner, muted outlines.
  - **Characters & Interactive Props:** Use **thick, high-contrast dark outlines** (`#1E1B1B`) so characters immediately pop off the screen on mobile `9:16` displays without blending into busy interiors.
- **Unified 3-Plane Everyday Staging:**
  - Every modern interior (hostel room, classroom, Indian metro/auto, late-night bedroom, chai stall, restaurant booth, office cubicle) uses **Background → Action Plane → Foreground Occlusion Plane** (study desks, dining tables, restaurant booths, car dashboards, hostel bunks) so characters physically sit behind surfaces, lean on tables, or slam laptops shut.

### 1.2 Whitelisted "Emotion Stages" (`backdrop_mode: "emotion_stage"`)
- Unlike documentary styles (where solid/minimal backdrops are banned), flat-cartoon comedy uses deliberate stylized **Emotion Backdrops** during fast Storytime rants or punchlines:
  - Crimson animated speed-line wall (rage rant),
  - Soft overhead spotlight in pitch black (existential spiral),
  - Clean minimalist pastel rant stage (rapid commentary).
- **Validation Rule:** Shots using these must explicitly declare `backdrop_mode: "emotion_stage"` in `scene.json`. `verify:scene` allows intentional animated emotion stages while continuing to **hard-block accidental blank/empty voids**.

### 1.3 Hard Never-Dos (Art Direction)
- **NEVER** use vintage parchment doodle-chibi faces, sepia ink, or archival paintings.
- **NEVER** render stiff talking-head stretches where a character stands motionless while reading jokes.
- **NEVER** illustrate lines literally one-by-one like a PowerPoint slide; visuals must escalate, subvert, or contrast the spoken line.

---

## 2. Dual-Format Comedy Director

*Zero Survival Skills* supports **both** comedic formats depending on what serves the episode best:
1. **Format 1 — Storytime Lead + Acted Cutaway Skits** (like *RG Bucket List*): Signature Lead delivers chaotic personal/observational commentary from a stylized room or `emotion_stage`, smash-cutting rapidly into acted character skits.
2. **Format 2 — Pure Sitcom Ensemble Skits:** Zero narrator—`2–5` characters share a scene trading rapid Hinglish/English banter with J-cuts, L-cuts, reaction cut-ins, and escalating physical chaos.

---

## 3. Expressive Comedy Pose Swaps & Speaking Cadence

- **`POOF!` Smoke-Cloud Pose & Expression Swaps:**
  - Replace brittle mouth overlays with crisp pose/expression swaps (`PoofCloudSwap`), subtle squash/stretch, and `faster-whisper` speech-interval head-bobbing cadence strictly on `is_speaking: true` characters.
  - Dedicated comedy reaction expressions triggered directly by script emotion tags: `jaw_drop`, `smug_grin`, `manic_scream`, `awkward_squiggly`, `deadpan_flat_line`.
- **Paired Eye-Mode Swaps & Micro-Acting:**
  - Expressive eye states: `normal_dots`, `suspicious_squint`, `wide_panic_rings`, `dead_inside`, `sparkle_delulu`, `wheeze_closed`.
  - Randomized **auto-blinks** every `2.5–4.0s` + **`deadpan_eye_twitch`** micro-loop specifically for awkward silent holds.
- **Syllable Micro-Scale Talk Pop:** Subtle `1–2%` squash-and-stretch on stressed syllables so flat-cartoon heads feel bouncy and alive.

---

## 4. Comedy-Tuned 4-Layer Motion & Exaggeration Engine

### Layer 1: Faster `12 fps` Snappy Springs & Motion Smears (~85% of Cuts)
- Tighter comedic spring curves (**`4–6` frames**: `Anticipation → Smear → Overshoot → Settle`) for snappy comedic timing.
- Dedicated **`1–2` frame comic motion-smear overlays** on sudden head-turns, slaps, double-takes, and panic sprints.

### Layer 2: Forged `2–4` Frame Comedy Mini-Cycles
Forge reusable `2×2` (4-frame) or `2`-frame `12 fps` comedy action loops directly inside character folders:
- `panic_shake`, `wheeze_laugh`, `frantic_typing`, `head_bang_desk`, `awkward_sweat_fidget`, `walk_swagger`.

### Layer 3: Deadpan Holds, Secondary Sight Gags & Continuous Micro-Life
- **Intentional Deadpan Hold Grammar (`beat_type: "deadpan_hold"`):**
  - Comedy relies on deliberate **`1200–2500 ms` (`1.2–2.5s`) deadpan stare holds** (with subtle `deadpan_eye_twitch`, sliding sweat drop, or blink SFX and dead-silent BGM) right before an explosive snap-cut.
  - Tagging a beat with `beat_type: "deadpan_hold"` signals `verify:scene` and `qa:visual` to respect intentional comedic silence without triggering static-hold or duplicate-frame false positives.
  - Standard non-deadpan Comedy ceilings: **`16:9 <= 5000 ms`**, **`9:16` Shorts `<= 3500 ms`**.
- **Secondary Sight Gags:** Plant subtle background jokes (absurd wall posters, unhinged alarm times on a phone, a friend doing something chaotic in the background) to drive rewatches and comments.

### Layer 4: Selective `12 fps` FLF2V Hero Chaos (~15%) + Dramatic Anime Cut-Ins
- **FLF2V Hero Physical Comedy:** Use commercial-safe **`Wan 2.1 / 2.2 FLF2V`** or **`LTX-Video`** (`Apache-2.0`) on **Free Kaggle `GPU T4 x2`**, strictly **quantized to `12 fps`**, for wild physical interactions (tripping over a hostel chair, dramatic dodge, throwing a phone across the room, chaotic group scramble).
- **"Dramatic Anime / Hyper-Detailed Shock" Cut-Ins:**
  - Occasionally smash-cut from normal flat-cartoon style into a **`0.8–1.8s` dramatic anime or hyper-detailed shock face** on peak betrayals, fatal embarrassment, or absurd reveals (paired with speed-lines + heavy bass boom or anime sting).
  - **Rationing Rule:** Cap at **`2–4` per long-form episode** and **`0–1` per Short** so the tonal whiplash stays hilarious and never wears thin.

---

## 5. Sharded Asset Library & Series / One-Off Cross-Reuse

Organize all comedy assets under `assets/library/comedy/` using the sharded catalog architecture (`catalog_router.json` + `<= 25` entries per shard in `shards/` + per-asset folder with `manifest.json` containing visual descriptors, `dominant_colors`, `silhouette_shape`, `scale_ratio`, `anchor_points`, `associated_sfx`, and commercial license sidecar).

### 5.1 Series Cast vs. One-Off Cast (With Full Cross-Reuse)
- **Series Cast (`assets/library/comedy/series/<series_id>/cast/`):**
  - Permanent relatable **Main Lead + `2–3` recurring squad/family members** viewers bond with across episodes.
  - Forged with **`8–10` action poses + comedy mini-cycles**, Checkpoint 2 Contact Sheet approved, and permanently bound to their locked Doc #2 `voice_profile.json`.
- **One-Off Cast (`assets/library/comedy/one_offs/<char_id>/`):**
  - Fresh lead/cast packs for standalone episodes (**`4–6` core poses** each).
- **Cross-Reuse & Promotion Contract:**
  - Every character, prop, and location forged for a **one-off episode** is indexed with `reusable_as_cameo: true` (and `origin_type: "one_off" | "series" | "archetype"`) so it can be **reused seamlessly as a side character, background cameo, or recurring prop inside any series episode** (and vice versa) without re-forging.
- **Shared Archetypes & Props (`archetypes/`, `locations/`, `props/`):**
  - Reusable Indian & global archetypes (`3–5` poses each): `desi_mom`, `strict_professor`, `chaotic_roommate`, `unbothered_shopkeeper`, `auto_driver`, `corporate_manager`, `foreign_tourist` (matched to Doc #2's authentic global English voices).
  - Entity-linked comedy foley (`associated_sfx`): ceiling fan hum, distant Indian street honk, classroom murmur, WhatsApp/UPI ping, mechanical keyboard clatter, chair scrape, cricket chirps, and `assets/audio/sfx/comedy/` (`whooshes`, `boings`, `record scratches`, `slams`).

---

## 6. Dynamic & Expandable Comedy Gag Registry

Instead of hardcoding a fixed list of UI gags inside the renderer, implement a **modular Comedy Gag Registry (`packages/renderer/src/gags/comedy/registry.ts`)** where every gag template conforms to a shared props/timing/style contract (`ComedyGagTemplate`). Adding new gag templates in the future requires only dropping a new registered component into the registry—zero core renderer rewrites.

### 6.1 Built-In Launch Templates (Matched to `#1E1B1B` Ink Style)
- **`PhoneScreenGag`:** WhatsApp group chats, failed UPI payment screens, `6:00 / 6:05 / 6:10 AM` alarm stacks, incoming `"Mom Calling"` panic screens.
- **`ExpectationVsRealitySplit`:** Glamorous fantasy split vs. brutal hostel/budget reality split.
- **`BrainCommitteeGag`:** Two miniature versions of the Lead arguing inside his head.
- **`AnimeShockFreezeGag`:** Speed-lines, dramatic shadow lines, soul-leaving-body overlay, or hyper-detailed shock freeze + bold comic impact card.
- **`TimeCardSlamGag`:** Snappy interstitial cards (`"3 HOURS LATER"`, `"NEXT MORNING"`, `"2 MINUTES INTO THE EXAM"`).
- **Dynamic Extensibility:** `scene.json` references gags by `gag_id` + typed `payload` validated dynamically against the registry so future templates (e.g., `ExamHallCountdownGag`, `ResumeRoastGag`, `SplitBillCalculatorGag`) plug in seamlessly.

---

## 7. Preserved Channel Packaging, Tone, Subtitles & Clean-Export Hygiene

- **Runtime & Structure (Series Mode):** `20–25 min` multi-episode `16:9` Series Mode (`4–12` episodes/season, `4–8` chapters/episode), `0–5s` hook, `8s` cold open → `2s` sting, `mid_video_cta: none`, `10s` outro, `9:16`-only watermark (`top_left`, `0.3` opacity), `1s` mid-roll breathers, button payoff ending.
- **BGM & Audio:** `comedy_upbeat` / `awkward_tension` / `chaos_panic` BGM pools, hard `[BGM CUT]` before deadpan punchlines, `48 kHz` / `-14 LUFS` / `-1.0 dBTP`.
- **Monetization-Smart Profanity:** First `15s` strictly clean; unfiltered Hinglish/English slang natural after `~1 min` where voice earns it (`script.md` & `tts_text` raw/unmasked).
- **Zero Burned-In Dialogue Captions (Per Doc #2 Section 7):** `burn_captions_16x9: false`, `burn_captions_9x16: false` (only intentional diegetic UI/gag text stays on screen). Export **Romanized Hinglish `.srt`** files for both the `16:9` master and **each rebased `9:16` Short** with display-only profanity masking (`f*ck`, `sh*t`).
- **Checkpoint 2 & Visual QA:** Mandatory **universal Checkpoint 2** Contact Sheet approval + automated `>= 15%` alpha edge-clip rejection + Canonical Alpha-BBox Auto-Normalizer for all newly forged characters/props/locations/FLF2V clips + deterministic 5-point Shorts `npm run qa:visual` Contact Sheet gate (with 3-frame motion-transition strips).
- **Clean-Export Metadata & Watermark Sanitization (Studio-Wide Invariant):** Every forged PNG, mastered WAV, and rendered MP4 (`16:9` + all `9:16` Shorts + thumbnails) must be stripped of all PNG text/C2PA (`caBX`) chunks, EXIF/XMP, generator prompts/seeds, audio RIFF/ID3 tags, MP4 container/encoder metadata (`Made with Remotion`, `comment`, `Lavf`, `Lavc`), and H.264 x264 SEI NALs (`-bsf:v filter_units=remove_types=6`) so zero hidden AI provenance leaks into deliverables. *(Full FFmpeg/Pillow/audit engineering specification lives in **Doc #5: `shorts_clean_export_hygiene_visual_qa_v2.md`**.)*