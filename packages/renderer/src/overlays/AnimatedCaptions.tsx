import type { ReactNode } from "react";
import type { BoxRegion } from "../engine/layout.js";
import type { AspectRatio } from "../scene/schema.js";

export interface CaptionPageToken {
  text: string;
  fromMs: number;
  toMs: number;
}

export interface CaptionPageItem {
  text: string;
  startMs: number;
  durationMs: number;
  tokens: CaptionPageToken[];
}

export interface CaptionBurnFlags {
  burn_16x9: boolean;
  burn_9x16: boolean;
}

export function shouldBurnCaptions(aspect: AspectRatio, flags: CaptionBurnFlags): boolean {
  return aspect === "16:9" ? flags.burn_16x9 : flags.burn_9x16;
}

const CAPTION_PROFANITY_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  maskIndex: (match: RegExpMatchArray) => number;
}> = [
    // fuck + compounds/inflections (fuck -> f*ck, Fucking -> F*cking, motherfucker -> motherf*cker)
    {
      pattern:
        /^(mother|cluster|mind|brain|butt|rat|un|god)?(f)(u)(ck(?:s|ed|er|ers|ing|in|ings|tard|wad|face|head|boy|boi|wit|off|up)?)$/i,
      maskIndex: (m) => (m[1]?.length ?? 0) + 1,
    },
    // shit + compounds/inflections (shit -> sh*t, bullshit -> bullsh*t)
    {
      pattern:
        /^(bull|horse|dog|bat|ape|dip|jack|holy|no|deep|full|half)?(sh)(i)(t(?:s|te|ty|tier|tiest|ting|ted|ter|ters|head|heads|hole|holes|show|shows|storm|storms|stain|stains|face|faced|bag|bags|load|loads|post|posts|posting|talk|talking|less)?)$/i,
      maskIndex: (m) => (m[1]?.length ?? 0) + 2,
    },
    // bitch + inflections (bitch -> b*tch)
    {
      pattern: /^(b)(i)(tch(?:es|ed|ing|in|y|ier|iest|iness|boy|face)?)$/i,
      maskIndex: () => 1,
    },
    // bastard + inflections (bastard -> b*stard)
    {
      pattern: /^(b)(a)(stard(?:s|ly)?)$/i,
      maskIndex: () => 1,
    },
    // cunt + inflections (cunt -> c*nt)
    {
      pattern: /^(c)(u)(nt(?:s|y|ish)?)$/i,
      maskIndex: () => 1,
    },
    // asshole / arsehole (asshole -> a*shole, arsehole -> a*sehole)
    {
      pattern: /^(a)(s)(sholes?)$/i,
      maskIndex: () => 1,
    },
    {
      pattern: /^(a)(r)(seholes?)$/i,
      maskIndex: () => 1,
    },
    // whore, slut, dickhead, cocksucker
    {
      pattern: /^(wh)(o)(r(?:e|es|ing))$/i,
      maskIndex: () => 2,
    },
    {
      pattern: /^(sl)(u)(t(?:s|ty|tier|tiest)?)$/i,
      maskIndex: () => 2,
    },
    {
      pattern: /^(d)(i)(ckheads?)$/i,
      maskIndex: () => 1,
    },
    {
      pattern: /^(c)(o)(cksuck(?:er|ers|ing))$/i,
      maskIndex: () => 1,
    },
  ];

/**
 * Display-only caption stylizer: replaces a single interior character with `*`
 * on heavy English profanity and common inflections while preserving case,
 * punctuation, whitespace, and 1:1 token boundaries for karaoke highlighting.
 * Standard dark/historical words (kill, blood, murder, war, hell, damn, dead, sin)
 * and innocent substrings (classic, assassin, scunthorpe, shutter) remain untouched.
 */
export function stylizeCaptionProfanity(text: string): string {
  return text.replace(/\b[A-Za-z]+\b/g, (word) => {
    for (const rule of CAPTION_PROFANITY_PATTERNS) {
      const match = word.match(rule.pattern);
      if (match) {
        const idx = rule.maskIndex(match);
        return `${word.slice(0, idx)}*${word.slice(idx + 1)}`;
      }
    }
    return word;
  });
}

export interface AnimatedCaptionsProps {
  aspect: AspectRatio;
  flags: CaptionBurnFlags;
  pages: ReadonlyArray<CaptionPageItem>;
  timeMs: number;
  region: BoxRegion;
  fontFamily: string;
  accentColor: string;
}

/**
 * Config-driven animated word-highlight captions.
 * Strictly renders `null` when burn_captions_16x9 / burn_captions_9x16 is `false`
 * (e.g., Hindi & Hinglish defaults in `studio_config.json`), keeping video clean for `.srt`.
 */
export function AnimatedCaptions(props: AnimatedCaptionsProps): ReactNode {
  if (!shouldBurnCaptions(props.aspect, props.flags)) {
    return null;
  }

  const activePage = props.pages.find(
    (p) => props.timeMs >= p.startMs && props.timeMs < p.startMs + p.durationMs,
  );
  if (!activePage) {
    return null;
  }

  const isVertical = props.aspect === "9:16";
  return (
    <div
      data-overlay="animated-captions"
      data-aspect={props.aspect}
      style={{
        position: "absolute",
        left: props.region.x,
        top: props.region.y,
        width: props.region.width,
        height: props.region.height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        pointerEvents: "none",
        zIndex: 30,
      }}
    >
      <div
        style={{
          display: "inline-flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "baseline",
          columnGap: isVertical ? 14 : 12,
          rowGap: 4,
          padding: isVertical ? "14px 26px" : "10px 26px",
          borderRadius: 14,
          backgroundColor: "rgba(18, 24, 22, 0.86)",
          border: isVertical ? `2px solid ${props.accentColor}88` : undefined,
          fontFamily: props.fontFamily,
          fontWeight: 900,
          fontSize: isVertical ? 52 : 46,
          lineHeight: 1.22,
          color: "#FFFFFF",
          textShadow: "0 3px 10px rgba(0,0,0,0.85)",
          maxWidth: "100%",
        }}
      >
        {activePage.tokens.map((tok, idx) => {
          const isActive = props.timeMs >= tok.fromMs && props.timeMs < tok.toMs;
          return (
            <span
              key={`${activePage.startMs}-${idx}`}
              style={{
                display: "inline-block",
                color: isActive ? props.accentColor : "#FFFFFF",
                transform: isActive ? "scale(1.07)" : "scale(1)",
              }}
            >
              {stylizeCaptionProfanity(tok.text)}
            </span>
          );
        })}
      </div>
    </div>
  );
}
