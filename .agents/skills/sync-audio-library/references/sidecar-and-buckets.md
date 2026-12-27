# Audio Library Buckets & Sidecar Schema Reference

Reference for `packages/audio/src/library/schema.ts` and `packages/audio/src/library/sync.ts`.

## Canonical Directory Layout (`assets/audio/`)
- **BGM Moods (`assets/audio/bgm/<mood>/` — 9 launch moods):**
  - Comedy: `comedy_upbeat`, `awkward_tension`, `chaos_panic`
  - History: `history_narration`, `history_march`, `history_tragedy`
  - Dark Romance: `dark_tension`, `romantic_melancholy`, `betrayal_cliffhanger`
- **First-Class SFX Buckets (`assets/audio/sfx/<bucket>/`):**
  - `comedy` — cartoon pops/boings/whooshes, record scratches, keyboard typing, door slams, awkward crickets, UI chimes/clicks, comic reactions
  - `history` — quill/pen/paper/books/typewriter, stamps, war drums, cannons/explosions, medieval weapons, horse gallops, crowds/wallas, church bells, campfires
  - `drama` — heartbeats, braams, risers, subdrops, impacts, rain/thunder/storms, wind, footsteps, doors, moody domestic foley
  - `general` — off-genre utility SFX (drum-kit hits, appliances, animals/creatures, vehicles, sports) searchable without cluttering genre buckets
- **License Certificates (`assets/audio/_licenses/`):** Tracked PDF/TXT/XLSX proof of commercial-safe pack licenses.

## Strict `.meta.json` Sidecar Schema (`AudioTrackSidecarSchema`)
Per-file `<filename>.wav.meta.json` overrides folder `_folder.meta.json` (tags/mood_tags merge cleanly):

```json
{
  "license": "Royalty-Free-Commercial",
  "source": "Mixkit SFX",
  "tags": ["sfx", "comedy", "record_scratch", "vinyl"],
  "sfx_type": "one_shot",
  "original_filename": "record_scratch__mixkit-record-player-vinyl-scratch-702.wav",
  "original_rel_path": "new_sfx/comedy/record_scratch__mixkit-record-player-vinyl-scratch-702.wav",
  "processing": {
    "sample_rate_hz": 48000,
    "channels": 2,
    "codec": "pcm_s16le",
    "leading_silence_trimmed_ms": 0,
    "peak_limited": false,
    "source_max_volume_db": -1.2,
    "output_max_volume_db": -1.2,
    "processed_at": "2026-12-27T13:14:00.000Z"
  }
}
```

- `sfx_type`: `"one_shot" | "ambience_loop" | "bgm"` (optional; propagated to `audio_library.json`).
- `license`: Optional in sidecar — defaults to `Royalty-Free-Commercial` (or automatically infers `YouTube-Audio-Library` when `source` mentions YouTube Audio Library).
- `mood_tags`: Optional array (recommended on `bgm` tracks).
- `author`, `source_url`, `notes`: Optional strings.
