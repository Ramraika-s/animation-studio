/**
 * Pure browser-safe caption profanity stylizer & control-tag sanitizer.
 * Single source of truth shared by `@dark-romance-studio/audio` `.srt` export
 * and `@dark-romance-studio/renderer` `AnimatedCaptions.tsx` (ZERO Node imports).
 */

export const CAPTION_PROFANITY_PATTERNS: ReadonlyArray<{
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
 * punctuation, whitespace, and 1:1 token boundaries.
 * Non-profane dark/historical words (kill, blood, murder, war, hell, damn, dead, sin)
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

const CONTROL_TAG_BRACKET_RE = /\[(?:[^\]]+)\]/g;
const CONTROL_TAG_ANGLE_RE =
  /<(?:laugh|laughs|sigh|sighs|whisper|whispers|chuckle|chuckles|gasp|gasps|cough|coughs|giggle|giggles|groan|groans|yawn|yawns|snort|snorts|break|pause)[^>]*>/gi;
const CONTROL_TAG_PAREN_RE =
  /\((?:laughs?|sighs?|whispers?|chuckles?|gasps?|coughs?|giggles?|groans?|yawns?|snorts?)\)/gi;

/**
 * Strips any leaked TTS/beat/direction control tags (`[BGM CUT]`, `[BEAT 0.4s]`,
 * `[DEADPAN]`, `[S1]`, `<laugh>`, `(sighs)`) before `.srt` display export.
 */
export function stripSubtitleControlTags(text: string): string {
  return text
    .replace(CONTROL_TAG_BRACKET_RE, " ")
    .replace(CONTROL_TAG_ANGLE_RE, " ")
    .replace(CONTROL_TAG_PAREN_RE, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;!?।॥])/g, "$1")
    .trim();
}

export function sanitizeSubtitleTokenText(text: string): string {
  const leading = /^\s+/.test(text) ? " " : "";
  const stripped = stripSubtitleControlTags(text);
  if (!stripped) return "";
  return `${leading}${stylizeCaptionProfanity(stripped)}`;
}
