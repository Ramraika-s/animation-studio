# 01 — Buried Timeline Visual & Rig Engine (v2 Architecture Blueprint)

> **Scope:** `history` (`Buried Timeline` / `@buriedtimeline_zero`) ONLY.
> **Philosophy:** **Quality over speed.** Use **Colab Pro (`A100` default / `L4` fallback, pure native `bf16`)** for `BTIMELINE2D.` Asset Forge (`FLUX.2-klein-base-4B` + `Ep 08` LoRA) and Layer 4 video clips, **Kaggle `GPU T4 x2`** for TTS/voice synthesis only (with GUI-vs-API checkpoint), and **Local Fedora** for `rembg` cutouts, scrubbing, Edge-Clip detection, QA, and Remotion rendering. Never compromise visual craft, character acting, or geographic/historical accuracy.
> **Style Lineage:** Inspired by *OverSimplified* + `@HeyHistorically`'s punchy 2D comedy energy, forged into an unmistakable original **Buried Timeline** visual identity.

---

## 1. Unified Art Bible (`Buried Timeline` Signature Look)

Every element on screen—characters, rooms, ship decks, props, maps, and modern meme cutaways—**must** share one cohesive 2D hand-inked cel-shaded world.

### Core Visual DNA
- **Character Proportions:** **Minimalist Doodle-Chibi** (compact expressive bodies, oversized rounded heads, stubby expressive hands, readable at mobile Shorts scale).
- **Original Brand Signature (Anti-Clone Twist):**
  - **Face / Skin Tone:** Warm parchment-ivory (`#F6EFE2`) instead of clinical stark white.
  - **Ink Outlines:** Thick, consistent dark sepia-ink (`#1C1815`) across all characters, props, and environments.
  - **Shading:** Clean 2-tone cel-shading with a subtle warm/cool-slate inner shadow tucked under hats, hairlines, chin/cheeks, and clothing folds (gives studio polish without clutter).
  - **Channel Palette Accents:** Brass gold (`#E8B86D`), deep maritime slate (`#1C2522`), crimson alert (`#B83B3B`), and aged parchment (`#F5EAD4`).
- **Expressive Acting Rules:**
  - **Non-Front Head Angles:** Frequently use head tilts, 3/4 turns, upward/downward gazes, and leaning postures instead of dead-front symmetrical stares.
  - **Extreme Scale Shifts:** Shrink eyes to suspicious slits, droop lids for exhaustion, widen for panic; scale mouths from tiny smug curves to massive wide-open jaws when shouting.
  - **Hands & Micro-FX Framing the Face:** Use salutes, fans, binoculars, hand-on-chin scheming, collar grabs, sigh clouds, anger veins, and sweat drops to sell emotion instantly.

### Hard Never-Dos (Art Direction)
- **NEVER** paste flat bright vector puppets onto realistic oil paintings or dark archival photographs (eliminates the "sticker glued onto wallpaper" mismatch).
- **NEVER** default to stiff hands-down standing poses.
- **NEVER** render flat solid-color background voids (`#1C2522` empty screens) or empty placeholder rectangles.

---

## 2. Sharded, Category-Isolated Asset Library & Manifests

Every episode permanently compounds a clean, searchable, non-bloating studio library.

### Folder Hierarchy
```text
assets/library/history/
├── catalog_router.json              # Tiny router pointing to active shards by type
├── shards/
│   ├── characters_001.json          # Max 25 entries per shard (prevents context bloat)
│   ├── props_001.json
│   ├── vehicles_001.json
│   └── locations_001.json
├── characters/
│   ├── named/<character_id>/        # e.g., tsar_nicholas_ii, admiral_togo, napoleon
│   └── archetypes/<archetype_id>/   # e.g., sailor_1900s, roman_senator, modern_barista_gag
├── props/<prop_id>/                 # e.g., binoculars, codfish, telegram_slip, z_flag
├── vehicles/<vehicle_id>/           # Modular multi-part rigs (ships, planes, cannons)
├── locations/<location_id>/         # 3-plane 2D inked rooms & exteriors
└── fx/<fx_id>/                      # Comic FX (sigh_cloud, anger_vein, sweat_drop, splash)
```

### Per-Asset Subfolder & Local `manifest.json`
Every character, prop, vehicle, or location lives in its own folder with:
- `master_reference.png` (canonical identity anchor for all future `--ci` poses via `FLUX.2-klein-base-4B` + `Ep 08` LoRA on Colab Pro `A100`/`L4` pure `bf16`; `Qwen/Qwen-Image-Edit-2511` kept only as an **optional fallback** for rare high-precision in-place costume edits).
- Pose PNGs, 2-frame stationary action pairs (with 2-seed pick per frame), 1 clean side-stride walk cutout, or modular sub-part PNGs (`hull.png`, `turret.png`, `propeller.png`, `smoke_puff.png`).
- **`manifest.json`** (`AssetManifestSchema v2.0.0`) containing rich visual & placement metadata so future episodes never guess:
  - `id`, `display_name`, `category` (`named` | `archetype` | `prop` | `vehicle` | `location`), `era`, `tags[]`.
  - `visual_descriptors`: `dominant_colors[]`, `silhouette_shape`, `hat_or_headgear`, `notable_features`, `usage_notes`.
  - `layout_metrics`: `scale_ratio`, `facing_default` (`left` | `right`), `ground_anchor_y`, `waist_occlusion_y`, `mouth_anchor` (normalized `0..1`), `hand_prop_anchor` (normalized `0..1`).
  - `associated_sfx[]`: Entity-linked ambient/foley audio cues (see Section 5).
  - `poses[]`, `action_cycles[]`, `parts[]`, `approval_status` (`pending` | `approved`), and commercial license/provenance sidecar link.

### Expandable Character Pack Sizing & Verified Option A Asset Forge Standards (Append-Only)
- **Primary Forge Engine (Colab Pro Pure Native `bf16`):** **`FLUX.2-klein-base-4B`** (`Apache-2.0`) + **`btimeline2d_flux2_klein_4b_v1-000008.safetensors` (`Ep 08`)**, **`28` steps**, **`CFG 4.0`**, pure `bf16` (`MEM_FLAGS = []`). Recommended runtimes: **`L4` + High-RAM OFF** for small batches (cost-efficient), **`A100` + High-RAM OFF** for full episodes (**NEVER** run `musubi-tuner` `FLUX.2-klein` `bf16` on non-`bf16` Tesla T4 GPUs — proven `~14.6 min/img` fallback vs `31.8 s/img` at `10.22 GiB` VRAM on A100).
- **Primary ~75% Episode Workflow (Option A — Whole-Scene Flat-Stage + `--ci` Beats):**
  - Forge unified `1344×768` bright eye-level flat-stage **`"Medium shot"`** base frames (`scene_beats` → `scenes/<scene_id>/`, **`0.85–0.90`**, default **`0.90`**, multi-seed Stage 1 pick saved as `base_reference.png`) with characters filling ~75–80% of frame height.
  - Forge Stage 2 **`reaction_frames`** via whole-scene `--ci` at **`0.80`**, anchored **directly to `base_reference.png`** (never beat-to-beat chaining), keeping room/props locked while changing only poses, expressions, or small held props. Previewed automatically via `600 ms` `672×384` `preview_<scene_id>_beats.gif`. Keep `scenes/` episode-only outside `assets/library/history/`.
- **Reusable Cutout LoRA Strengths (~25% Overlays, Busts, Maps & Props):**
  - **`0.95`:** Isolated characters, `master_reference.png` candidates, reaction busts, `--ci` pose packs, and 2-frame action pairs.
  - **`0.75`:** Reusable flat-stage empty backdrops, standalone props/vehicles, and solid bottom-edge foreground barriers (never freestanding 4-legged open tables as `fg_occlusion`).
- **Optional Edit Fallback:** `Qwen/Qwen-Image-Edit-2511` (`Apache-2.0`) strictly for rare high-precision in-place costume edits (`134.3 s/img`, `21.55 GiB` VRAM w/ fp8 layerwise casting + CPU offload vs FLUX's `31.8 s/img`, `10.22 GiB` VRAM).
- **Named Main Historical Figures:** Forge **6–8 reusable action poses** initially (`pointing_command`, `hands_up_panic`, `arms_crossed_smug`, `holding_prop`, `leaning_desk`, `facepalm_done`, `scheming_lean`, `action_dash`).
- **Minor / Archetype Characters:** Forge **3–4 core poses** initially to focus GPU time on hero action panels.
- **Stage 1 Multi-Seed Master & Direct `--ci` Identity Rules:** Always run Stage 1 multi-seed master selection first so the user picks the chunkiest chibi master (never auto-lock a stretched seed). Inject each character's verbatim **`identity_anchor`** (4–5 iconic traits) into every `--ci` pose and action-frame prompt. Always anchor every `--ci` pose directly to `master_reference.png` (**never** pose-to-pose chaining).
- **Backdrop & Prompt Hygiene (Strict Flat RGB in Colab):** Isolated full-body characters, props, and solid bottom-edge barriers strictly on **`#F2EDE4` warm cream**; reaction busts strictly on **`#DDE2E5` cool grey**. **NEVER** use **`#8FA89B` sage-grey** (leaks dark floor shadows under boots), literal **`"dark oval shadow(s)"`** (causes stray black coaster discs — write `"standing firmly on the floor"`), dark 3D architectural stone halls under pasted cutouts, or freestanding 4-legged open tables as `fg_occlusion`. Keep `rembg` cutouts and `scrubPngFile()` strictly local.
- **Append-Only Growth:** Whenever a future episode needs a new pose for an existing character, forge *only* the new pose anchored to `master_reference.png`, pass Checkpoint 2 approval, and append it to that character's `manifest.json` without regenerating existing sprites.

### Modular Multi-Part Rigging Scope
- **Characters:** Forged pose-sprites + 2–4 frame action cycles + calibrated hand-inked mouth swaps (looks genuinely hand-drawn with zero awkward elbow/shoulder seams).
- **Vehicles & Interactive Props:** Separate modular sub-part layers rigged in Remotion (e.g., battleships with rotating turrets & animated smokestack puffs, biplanes with spinning propellers, fluttering flags, recoiling cannons).

---

## 3. 4-Layer Full Studio Hybrid Motion Architecture

To show **real movement** between poses rather than flat PNG slideshow switching, combine four motion layers:

### Layer 1: `12 fps` Cartoon Physics Transitions (`Anticipation → Smear → Overshoot → Settle`)
Every pose swap runs a crisp 6-to-8 frame spring transition in Remotion:
1. **Anticipation (`2 frames`):** Subtle squash (`scaleY: 0.90, scaleX: 1.08`) and counter-lean (`-4°`).
2. **Snap / Motion Smear (`1–2 frames`):** Quick directional stretch + brief inked smear/whoosh accent on the exact swap frame.
3. **Overshoot (`2 frames`):** New pose pops slightly past rest (`scaleY: 1.07, scaleX: 0.94`, tilt `+5°`) synced to a subtle cloth/whoosh SFX.
4. **Settle (`2–3 frames`):** Springs cleanly to `1.0`.

### Layer 2: Motion Assets — Walk Cutouts & Planted 2-Frame Micro-Beats
Benchmarked asset strategy for crisp, drift-free `12 fps` motion:
- **Walks / Marches:** Use **1 clean side-stride cutout** paired with Remotion procedural `12 fps` hop/slide motion (**NEVER** use independent diffusion seeds or `2×2` sprite sheets for 4-frame full-body walk cycles).
- **Stationary Physical Actions (`slam_up`/`slam_down`, `wave_l`/`wave_r`, `shrug`, `panic_shake`):** Forge **planted 2-frame front/three-quarter micro-beats** anchored directly to `master_reference.png` with **`num_seeds: 2` pick per frame** so the user chooses the tightest stance match (reviewed via a `250 ms` / `4 fps` preview GIF).
- **Expressive Re-Posing Never-Do:** **NEVER** use 4-step Distilled (`FLUX.2-klein-4B`) for expressive chibi re-posing; always use `FLUX.2-klein-base-4B` (`28` steps, `CFG 4.0`, `Ep 08 @ 0.95`).

### Layer 3: Continuous Secondary Life & Hand-Inked Mouth Swaps
Characters are never completely frozen even during a 2-second hold:
- **Expressive Hand-Inked Mouth Swaps:** Stylized sepia-ink mouth shapes (`A/E/O/F/closed/shouting/smirk`) projected proportionally onto each character's calibrated `mouth_anchor`, driven by Rhubarb `lipsync.json` using **episode-absolute `timeMs`** strictly when `is_speaking: true` and on screen.
- **Auto Secondary Motion:** Automatic eye blinks every `2.5–4.0s`, subtle syllable-reactive head bob/tilt anchored to feet or desk plane, and animated comic FX overlays (puffing sigh clouds, trembling anger veins, sliding sweat drops, fluttering fans).

### Layer 4: Selective `12 fps`-Quantized First-Frame-to-Last-Frame AI Motion (~15% Hero Shots)
For complex continuous physical interactions (scuffles, grabbing someone by the collar, throwing binoculars into the sea, dramatic turns across a room):
- Use an open-source commercial-safe **First-Frame → Last-Frame Video (FLF2V)** model on **Colab Pro (`A100`/`L4`, pure `bf16`)** (`Wan 2.1/2.2 FLF2V` or `LTX-Video`, `Apache-2.0`), feeding approved `Pose A` as the start frame and `Pose B` as the end frame.
- **Mandatory `12 fps` Quantization (`on twos`):** Downsample generated clips to `12 fps` and color/ink-match them to the scene so they blend seamlessly beside hand-drawn sprite cuts without floaty AI morphing.

---

## 4. 3-Plane 2D Environments & Physical Interaction Staging

- **Unified Whole-Scene Flat-Stage Beats (~75% — Primary Option A Workflow):** For dialogue, confrontation, prop handoffs, and punchlines, forge unified bright eye-level `"Medium shot"` `1344×768` flat-stage bases (`Ep 08 @ 0.85–0.90`) + room-locked `--ci` reaction beats (`0.80`, anchored to `base_reference.png`), rendered natively via `beat_frames` / `whole_scene_plate` with `12 fps` cuts, punch-zooms, shock micro-shake, and `9:16` `scene_focal_x` crop safety (zero dark vignette dimming).
- **3-Plane Overlays & Reusable Cutouts (~25%):** When using `d3-geo` Vintage Atlas maps, gag cutaways, busts, props, or solid bottom-edge foreground barriers (`counter`, `podium`, battlement), align to `waist_occlusion_y` / `occlusion_surface_y` with bottom `clipPath` masking so no boots ever leak underneath. Never paste cutouts onto dark 3D architectural stone halls or freestanding 4-legged open tables.

---

## 5. Entity-Linked Ambient & Action Audio (`associated_sfx`)

Visual motion is paired with grounded sound design automatically via `manifest.json`:
- **Vehicles & Environments:** Sailing ships layer subtle ocean swell + hull creak; flying planes layer prop-engine doppler pass; marching armies layer rhythmic boots; war rooms layer faint parchment/murmur room tone.
- **Action Beats:** Pose snaps, desk slams, cannon flashes, UI pings, and stamp thuds trigger tight foley cues ducked cleanly beneath speech for phone-speaker clarity.

---

## 6. Warm Illustrated Vintage Atlas (`d3-geo` 2.5D Tactical Maps)

- **Real Geography Only:** Permanently replace hand-coded SVG polygons with **`d3-geo` + Natural Earth TopoJSON** (`d3.geoNaturalEarth1()` / regional Albers & Mercator projections).
- **Warm Vintage Atlas Aesthetic:** Aged parchment landmasses, inked ocean textures with subtle bathymetry/grid lines, brass pins/compasses, crisp sepia coastlines, and color-coded faction border fills.
- **2.5D Cinematic Motion & Storytelling:** Subtle 2.5D tilted perspective, animated spline routes, moving ship/army chibi-icons, searchlight cones, cannon muzzle flashes, and water splash ripples—never an empty grid with a lone dot.

---

## 7. Seamless Modern Meme & UI Cutaway Templates

Reusable Remotion cutaway components styled with matching `#1C1815` ink outlines and `#F6EFE2` / `#E8B86D` palette so modern humor blends seamlessly into historical storytelling:
- **`FakeChatGag`:** Historical empires/leaders arguing in a group-chat/Discord UI with typing indicators, chibi avatars, and notification ping SFX.
- **`VersusClashGag`:** `ROUND 1` fighting-game clash screen with HP bars, dramatic diagonal split, and chibi portraits.
- **`ChecklistStrikeGag`:** Hand-drawn parchment/modern clipboard crossing items off with red ink stamps.
- **`PropPopupGag`:** An inked character hand sliding in from frame edge holding a physical map, newspaper, or modern gag prop.

---

## 8. Captions, `.srt` & Thumbnails *(Synced with Doc #2 Sec 7 & Doc #5)*

- **Zero Burned-In Dialogue Captions (Studio-Wide Default):** Set `burn_captions_16x9: false` and `burn_captions_9x16: false` on both `16:9` and `9:16` so the hand-inked animation breathes unobstructed.
- **Script-Locked `.srt` Export:** Ship `16:9` master `.srt` plus a dedicated **per-Short time-rebased `.srt`** (`<short_id>.en.srt`, starting at `00:00:00,000`) with display-only hard-profanity masking (`f*ck`, `sh*t`, etc.; never masking `blood`/`kill`/`murder`/`war`/`dead`). Keep a non-mutating `--burn-captions` CLI flag strictly for optional Reels/TikTok copies.
- **Intentional Diegetic Text Stays:** Year/location cards, map labels, `FakeChatGag` bubbles, newspaper headlines, and comic impact stamps stay rendered as scene art.
- **`9:16` Shorts Framing:** Full-bleed `1080×1920` with **zero decorative filmstrip borders** and adaptive luminance-aware `@buriedtimeline_zero` watermark backing.
- **Thumbnails (`1280×720`):** 3 distinct high-CTR variants (`dramatic_closeup`, `versus_split`, `hook_reaction`) with real forged/rendered hero art, expressive chibi acting, zero empty boxes, and clamped `3–5` word hooks.
- **Serialized Series Outro (`CinematicSeriesOutro`):** Multi-part serialized `Buried Timeline` episodes MUST end with **`CinematicSeriesOutro`** — a full-bleed `1344×768` teaser plate (2-beat `--ci` sky/lighting shift + `1.0 → 1.05` subtle zoom), animated `16:9` letterbox mattes / clean `9:16` theatrical gradient veil, and high-contrast WCAG `>= 4.5:1` serif typography (`eyebrow`, `next_episode_title`, `teaser_line`, `continue_cta`). **ZERO** fake YouTube end-card boxes or subscribe circles.

---

## 9. Universal Checkpoint 2 & Deterministic Visual Physics / Logic QA Gates

### Mandatory Human Approval (Universal Checkpoint 2)
- Across **all 3 genres** (`history`, `comedy`, `dark_romance`), every newly forged character pack, vehicle rig, location plate, hero comic panel, and FLF2V clip **must** be stitched into a labeled Checkpoint 2 Contact Sheet for human sign-off. Only `"approved"` slots may enter `scene.json`.

### Automated Anti-Bad-Crop Gate (Pre-Checkpoint 2)
- Forge every character/prop sprite with **`15%+` transparent canvas breathing room** prior to `birefnet-general` alpha matting.
- Run an automated **Edge-Clip Detector** on the alpha mask: if opaque character pixels abruptly touch the top, left, or right frame border (indicating a sliced hat, hand, or prop), auto-reject and escalate to surgical regen before Checkpoint 2.

### Deterministic Pacing & Universal Visual Sanity / Domain Logic Gate (`verify:scene` + `qa:visual`)
- **Clean-Break Deterministic Ceilings:** History `16:9` static-hold ceiling **`<= 5000 ms`**; History `9:16` Shorts visual shift ceiling **`<= 3500 ms`**; cold open **`8–25s`** (`12–25s` mini-skit default, `8–12s` punchy narrator hook fallback; **first `15s` strictly clean of hard profanity**).
1. **Spatial & Domain Logic:**
   - Naval routes validated against land polygons (`d3.geoContains` -> **FAIL** if any ship route crosses dry land).
   - Land armies validated on land (unless explicitly tagged `amphibious`/`crossing`).
   - Aircraft operate in air-layer above terrain; faction flags/uniforms match the stated historical year.
2. **Grounding & Scale:** Characters anchor cleanly to floor/desk planes (no floating cutouts); foreground occlusion plates align to `waist_occlusion_y`; relative scales stay coherent unless tagged `comic_exaggeration`.
3. **Readability & Contrast:** Enforce WCAG **`4.5:1`** contrast on all badges/stamps (zero dark text on dark red/slate); zero text-over-compass or HUD collisions; zero crushed word spacing; adaptive contrast backing behind `@buriedtimeline_zero` watermark over light map regions.
4. **Beat-to-Visual Relevance:** Every shot declares an explicit `visual_intent` tied directly to its spoken lines so visuals always match the story being told.
5. **5-Point Shorts, 3-Frame Motion Strips & Optional Local VLM Critic:** `npm run qa:visual` inspects `16:9` keyframes, all `3` thumbnails, 3-frame motion-transition strips around smear/pose swaps and FLF2V clips, and **all Shorts at `START / 25% / 50% / 75% / END`** with zero blank, low-variance, or duplicate static frames, plus optional local `llama-server` (`./models/Qwen3.5-4B-UD-Q8_K_XL.gguf` + `--mmproj ./models/mmproj-F16.gguf`) advisory review before any full MP4 render.