#!/usr/bin/env bash
# dark-romance-studio Voice Polisher (Gender/Channel-Tuned DSP, Zero AI Resynthesis, Zero Clipping)
set -euo pipefail

IN="$1"
OUT_BASE="$2"
MODE="${3:-velvet_boy}"
mkdir -p "$(dirname "$OUT_BASE")"

case "$MODE" in
  velvet_boy)
    SR=48000
    CHAIN="aformat=sample_fmts=fltp,aresample=48000:resampler=soxr:precision=28,highpass=f=65:poles=2,equalizer=f=115:t=q:w=1.1:g=2.5,equalizer=f=310:t=q:w=1.5:g=-2.8,equalizer=f=950:t=q:w=1.8:g=-1.2,equalizer=f=2800:t=q:w=1.2:g=1.6,deesser=i=0.35:m=0.45:f=0.55:s=o,acompressor=threshold=-16dB:ratio=3.2:attack=5:release=60:knee=3:makeup=1,acompressor=threshold=-22dB:ratio=1.8:attack=25:release=180:knee=4:makeup=1.25,asoftclip=type=tanh:threshold=1.0,aexciter=amount=0.8:drive=4.0:blend=6:freq=6500:ceil=15000,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=10"
    ;;
  velvet_girl)
    SR=48000
    CHAIN="aformat=sample_fmts=fltp,aresample=48000:resampler=soxr:precision=28,highpass=f=105:poles=2,equalizer=f=215:t=q:w=1.2:g=2.2,equalizer=f=450:t=q:w=1.5:g=-2.5,equalizer=f=2400:t=q:w=1.8:g=-1.4,equalizer=f=4200:t=q:w=1.3:g=1.3,deesser=i=0.45:m=0.55:f=0.50:s=o,acompressor=threshold=-17dB:ratio=2.8:attack=6:release=65:knee=3:makeup=1,acompressor=threshold=-23dB:ratio=1.7:attack=28:release=190:knee=4:makeup=1.25,asoftclip=type=quintic:threshold=0.95,aexciter=amount=1.0:drive=4.5:blend=8:freq=7500:ceil=16500,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=11"
    ;;
  maya2)
    SR=24000
    CHAIN="aformat=sample_fmts=fltp,highpass=f=80:poles=2,equalizer=f=320:t=q:w=1.5:g=-1.8,equalizer=f=3000:t=q:w=1.2:g=1.2,deesser=i=0.35:m=0.45:f=0.55:s=o,acompressor=threshold=-16dB:ratio=2.8:attack=6:release=70:knee=3:makeup=1,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=10"
    ;;
  *)
    echo "Unsupported polish mode: $MODE (allowed: velvet_boy, velvet_girl, maya2)" >&2
    exit 1
    ;;
esac

ffmpeg -y -hide_banner -loglevel error -i "$IN" -af "$CHAIN" -ar "$SR" -ac 1 -c:a pcm_s16le "${OUT_BASE}.wav"
echo "Polished ($MODE, ${SR}Hz): ${OUT_BASE}.wav"
