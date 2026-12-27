Use the `produce-episode` skill to start a `dark_romance` episode (`en`, burned-in captions ON for 16:9 & 9:16, `mid_video_cta: none`, default `motion_comic_cuts`).

**Series / Season Slug:** [e.g., s01-<series-slug>]
**Episode Number & Slug:** [e.g., ep01-<episode-slug>]
**Abstract Idea / Season Premise:** [Ep 1: 2–3 lines with leads, obsession/secret, world, and arc. Ep 2+: 1–2 lines on what escalates next.]
**Target Length:** 9–12 minutes (aim for ~10.5 minutes)

Creative direction:
- Unrestricted setting, era, and lighting—let the premise drive the world (channel chrome/thumbnails still follow `studio_config.json`).
- Do NOT sanitize or play it safe: write visceral, obsessive, morally grey/black adult tension with sharp subtext and zero therapy-speak or moral lecturing. Keep opening 15s clean of hard profanity; mid-episode, do not restrict vocabulary (write raw unmasked words in `script.md` so TTS speaks them cleanly while heavy profanity auto-stylizes in captions). Keep visuals/intimacy YouTube-monetization safe via atmosphere, close-ups, and charged fade-to-black cuts (no explicit nudity, graphic sexual assault, or graphic gore).
- For **Episode 1**, draft `story_bible.json` (10–12 episode season arc + core cast visual invariants) and `location_bible.json` (3–5 reusable locations) alongside `script.md`. For **Episode 2+**, load existing bibles and continue directly from the prior cliffhanger.
- Structure: 8s cold open → 2s sting → 3–4 escalating acts with deliberate pauses + 2 natural 1s mid-roll breathers (~3.5 min & ~7.5 min) → sharp cliffhanger → 10s outro. Mark 2–4 standalone `9:16` Shorts (`30–55s`).
- Pick all `[BGM:]` and `[SFX:]` cues strictly from `assets/audio/audio_library.json`.
- Stop strictly at **Checkpoint 1** after writing `script.md` (and bibles for Ep 1) and initializing `pipeline_state.json`. Do NOT queue Kaggle Forge (Checkpoint 2), TTS, or Remotion renders until I approve.