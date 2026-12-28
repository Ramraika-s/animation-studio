#!/usr/bin/env bash
# Studio-Grade Voice Polisher (Gender-Tuned DSP, Zero AI Resynthesis, Zero Clipping)
# Modes:
#   velvet_boy   -> 48 kHz mono (Dark Romance male: close-mic chest warmth, grit, silky top)
#   velvet_girl  -> 48 kHz mono (Dark Romance female: 215 Hz fullness, de-essed, breathy air)
#   history_boy  -> 48 kHz mono (Documentary narrator: crisp authority, zero room mud)
#   maya2        -> 24 kHz mono (Clean Indian-studio voice, float headroom)
set -euo pipefail

IN="$1"
OUT_BASE="$2"
MODE="${3:-history_boy}"
mkdir -p "$(dirname "$OUT_BASE")"

case "$MODE" in
  velvet_boy)
    SR=48000
    # 1. Float + high-precision 48k upsample first (unlocks 12-16kHz harmonics)
    # 2. Chest proximity (+2.5dB @115Hz), heavy room de-box (-2.8dB @310Hz), clear nasal (-1.2dB @950Hz), intimate rasp (+1.6dB @2.8kHz)
    # 3. Dynamic de-ess -> Fast peak tamer -> Slow intimate glue -> Subtle analog preamp density (tanh) -> Even-harmonic studio air
    CHAIN="aformat=sample_fmts=fltp,aresample=48000:resampler=soxr:precision=28,highpass=f=65:poles=2,equalizer=f=115:t=q:w=1.1:g=2.5,equalizer=f=310:t=q:w=1.5:g=-2.8,equalizer=f=950:t=q:w=1.8:g=-1.2,equalizer=f=2800:t=q:w=1.2:g=1.6,deesser=i=0.35:m=0.45:f=0.55:s=o,acompressor=threshold=-16dB:ratio=3.2:attack=5:release=60:knee=3:makeup=1,acompressor=threshold=-22dB:ratio=1.8:attack=25:release=180:knee=4:makeup=1.25,asoftclip=type=tanh:threshold=1.0,aexciter=amount=0.8:drive=4.0:blend=6:freq=6500:ceil=15000,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=10"
    ;;

  velvet_girl)
    SR=48000
    # 1. Float + high-precision 48k upsample first
    # 2. Clean below 105Hz, true female warmth (+2.2dB @215Hz), de-box (-2.5dB @450Hz), tame shrillness (-1.4dB @2.4kHz), delicate presence (+1.3dB @4.2kHz)
    # 3. Stronger female dynamic de-ess -> Fast transient tamer -> Soft breath-lifting glue -> Clean silky saturation (quintic) -> Tube-like air
    CHAIN="aformat=sample_fmts=fltp,aresample=48000:resampler=soxr:precision=28,highpass=f=105:poles=2,equalizer=f=215:t=q:w=1.2:g=2.2,equalizer=f=450:t=q:w=1.5:g=-2.5,equalizer=f=2400:t=q:w=1.8:g=-1.4,equalizer=f=4200:t=q:w=1.3:g=1.3,deesser=i=0.45:m=0.55:f=0.50:s=o,acompressor=threshold=-17dB:ratio=2.8:attack=6:release=65:knee=3:makeup=1,acompressor=threshold=-23dB:ratio=1.7:attack=28:release=190:knee=4:makeup=1.25,asoftclip=type=quintic:threshold=0.95,aexciter=amount=1.0:drive=4.5:blend=8:freq=7500:ceil=16500,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=11"
    ;;

  history_boy|voxcpm|*)
    SR=48000
    # Crisp, authoritative YouTube documentary narrator (punchy, intelligible on phone speakers)
    CHAIN="aformat=sample_fmts=fltp,aresample=48000:resampler=soxr:precision=28,highpass=f=75:poles=2,equalizer=f=135:t=q:w=1.2:g=2.0,equalizer=f=340:t=q:w=1.5:g=-2.6,equalizer=f=3200:t=q:w=1.2:g=2.2,deesser=i=0.30:m=0.40:f=0.55:s=o,acompressor=threshold=-16dB:ratio=3.2:attack=5:release=55:knee=3:makeup=1,acompressor=threshold=-21dB:ratio=2.0:attack=20:release=140:knee=3:makeup=1.25,asoftclip=type=quintic:threshold=0.95,aexciter=amount=0.7:drive=3.5:blend=4:freq=6000:ceil=15000,silenceremove=start_periods=1:start_silence=0.10:start_threshold=-44dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.10:start_threshold=-44dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=9"
    ;;

  maya2)
    SR=24000
    # Crisp, lively 24kHz studio voice with float headroom + de-essing (fixes lead_panic clipping)
    CHAIN="aformat=sample_fmts=fltp,aresample=24000:resampler=soxr:precision=28,highpass=f=85:poles=2,equalizer=f=175:t=q:w=1.2:g=1.6,equalizer=f=380:t=q:w=1.4:g=-2.0,equalizer=f=3500:t=q:w=1.2:g=1.8,deesser=i=0.30:m=0.40:f=0.55:s=o,acompressor=threshold=-16dB:ratio=3.0:attack=6:release=60:knee=3:makeup=1,acompressor=threshold=-21dB:ratio=1.9:attack=20:release=140:knee=3:makeup=1.2,asoftclip=type=quintic:threshold=0.95,silenceremove=start_periods=1:start_silence=0.10:start_threshold=-42dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.10:start_threshold=-42dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=9"
    ;;
esac

OUT_WAV="${OUT_BASE}.wav"
ffmpeg -hide_banner -loglevel warning -y -i "$IN" \
  -af "$CHAIN" \
  -ac 1 -ar "$SR" -c:a pcm_s16le \
  -map_metadata -1 -fflags +bitexact -flags:a +bitexact \
  "$OUT_WAV"

echo "Studio WAV -> $OUT_WAV ($MODE,${SR}Hz mono pcm_s16le)"
