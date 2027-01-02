#!/usr/bin/env bash
# history-studio Voice Polisher (Gender/Channel-Tuned DSP, Zero AI Resynthesis, Zero Clipping)
set -euo pipefail

IN="$1"
OUT_BASE="$2"
MODE="${3:-history_boy}"
mkdir -p "$(dirname "$OUT_BASE")"

case "$MODE" in
  history_boy)
    SR=48000
    CHAIN="aformat=sample_fmts=fltp,aresample=48000:resampler=soxr:precision=28,highpass=f=75:poles=2,equalizer=f=140:t=q:w=1.2:g=1.8,equalizer=f=340:t=q:w=1.6:g=-2.2,equalizer=f=3100:t=q:w=1.2:g=1.5,deesser=i=0.35:m=0.45:f=0.55:s=o,acompressor=threshold=-16dB:ratio=3.0:attack=6:release=70:knee=3:makeup=1,acompressor=threshold=-22dB:ratio=1.7:attack=25:release=180:knee=4:makeup=1.2,asoftclip=type=tanh:threshold=1.0,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=9"
    ;;
  maya2)
    SR=24000
    CHAIN="aformat=sample_fmts=fltp,highpass=f=80:poles=2,equalizer=f=320:t=q:w=1.5:g=-1.8,equalizer=f=3000:t=q:w=1.2:g=1.2,deesser=i=0.35:m=0.45:f=0.55:s=o,acompressor=threshold=-16dB:ratio=2.8:attack=6:release=70:knee=3:makeup=1,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-46dB:detection=peak,areverse,loudnorm=I=-16:TP=-2.0:LRA=10"
    ;;
  *)
    echo "Unsupported polish mode: $MODE (allowed: history_boy, maya2)" >&2
    exit 1
    ;;
esac

ffmpeg -y -hide_banner -loglevel error -i "$IN" -af "$CHAIN" -ar "$SR" -ac 1 -c:a pcm_s16le "${OUT_BASE}.wav"
echo "Polished ($MODE, ${SR}Hz): ${OUT_BASE}.wav"
