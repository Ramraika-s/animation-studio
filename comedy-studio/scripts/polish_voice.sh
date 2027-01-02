#!/usr/bin/env bash
# comedy-studio Voice Polisher (Gender/Channel-Tuned DSP, Zero AI Resynthesis, Zero Clipping)
set -euo pipefail

IN="$1"
OUT_BASE="$2"
MODE="${3:-maya2}"
mkdir -p "$(dirname "$OUT_BASE")"

case "$MODE" in
  maya2)
    SR=24000
    CHAIN="aformat=sample_fmts=fltp,highpass=f=80:poles=2,equalizer=f=320:t=q:w=1.5:g=-1.8,equalizer=f=3000:t=q:w=1.2:g=1.2,deesser=i=0.35:m=0.45:f=0.55:s=o,acompressor=threshold=-16dB:ratio=2.8:attack=6:release=70:knee=3:makeup=1,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=10"
    ;;
  *)
    echo "Unsupported polish mode: $MODE (allowed: maya2)" >&2
    exit 1
    ;;
esac

ffmpeg -y -hide_banner -loglevel error -i "$IN" -af "$CHAIN" -ar "$SR" -ac 1 -c:a pcm_s16le "${OUT_BASE}.wav"
echo "Polished ($MODE, ${SR}Hz): ${OUT_BASE}.wav"
