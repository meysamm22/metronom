import type { BeatInfo, Song } from './types';
import { sectionBpm, sectionMeter } from './playback';
import type { TimeSignature } from './types';
import { reportError } from './report';

/*
 * Visual mode: for players who can't wear a click (pianists, singers). The
 * song is shown full screen, readable from a few metres, with what comes
 * next counted down, and the beat can also be felt (vibration) or seen from
 * further away (the camera flash).
 */

// ── Section colours ─────────────────────────────────────────────────────────

export interface SectionColor {
  /** Background and bright parts. */
  main: string;
  /** Darker shade, for the background gradient. */
  deep: string;
}

/**
 * Same kind of section, same colour, in every song: after a few songs
 * "orange = chorus" is read faster than any word. Checked in order, so
 * "Pre-chorus" is not taken for a chorus.
 */
const KINDS: { match: RegExp; color: SectionColor }[] = [
  { match: /^(pre|build|lift|climb|ramp)/, color: { main: '#a78bfa', deep: '#2e1065' } },
  { match: /^(chorus|refrain|hook)/, color: { main: '#f59e0b', deep: '#451a03' } },
  { match: /^(verse|strophe|a\b)/, color: { main: '#818cf8', deep: '#1e1b4b' } },
  { match: /^(bridge|middle|b\b)/, color: { main: '#2dd4bf', deep: '#042f2e' } },
  { match: /^(solo|lead|improv)/, color: { main: '#fb7185', deep: '#4c0519' } },
  { match: /^(intro|outro|end|coda|tag|ending|fade)/, color: { main: '#38bdf8', deep: '#082f49' } },
  { match: /^(break|interlude|drop|breakdown|vamp|turnaround|instrumental)/, color: { main: '#4ade80', deep: '#052e16' } },
];

/** Names that fit no kind still get a steady colour of their own. */
const OTHERS: SectionColor[] = [
  { main: '#f472b6', deep: '#500724' },
  { main: '#facc15', deep: '#422006' },
  { main: '#22d3ee', deep: '#083344' },
  { main: '#c084fc', deep: '#3b0764' },
];

export const END_COLOR: SectionColor = { main: '#cbd5e1', deep: '#0f172a' };

export function sectionColor(name: string): SectionColor {
  const key = name.trim().toLowerCase();
  const kind = KINDS.find((k) => k.match.test(key));
  if (kind) return kind.color;
  let hash = 0;
  for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return OTHERS[Math.abs(hash) % OTHERS.length];
}

// ── Countdown ───────────────────────────────────────────────────────────────

export interface Countdown {
  /** What comes next: a section, or the end of the song. */
  target: string;
  isEnd: boolean;
  color: SectionColor;
  /** Bars until it starts, counting this one. */
  barsLeft: number;
  /** On the last bar: beats until it starts, counting this one. */
  beatsLeft: number;
  lastBar: boolean;
  /** Set when the next section has another tempo or meter. */
  change?: { bpm: number; timeSignature: TimeSignature };
}

/** "CHORUS in 2 bars", and on the last bar "CHORUS in 3, 2, 1". */
export function countdown(song: Song, beat: BeatInfo): Countdown {
  const barsLeft = beat.totalBars - beat.bar + 1;
  const beatsLeft = beat.totalBeats - beat.beat + 1;
  const lastBar = barsLeft === 1;
  // During a count-in the section it leads into is next.
  const nextIndex = beat.countIn ? beat.sectionIndex : beat.sectionIndex + 1;
  const next = song.sections[nextIndex];
  if (!next) {
    return { target: 'End', isEnd: true, color: END_COLOR, barsLeft, beatsLeft, lastBar };
  }
  const bpm = sectionBpm(song, next);
  const timeSignature = sectionMeter(song, next);
  const changes =
    !beat.countIn &&
    (timeSignature !== beat.timeSignature || Math.round(bpm) !== Math.round(beat.bpm));
  return {
    target: next.name,
    isEnd: false,
    color: sectionColor(next.name),
    barsLeft,
    beatsLeft,
    lastBar,
    change: changes ? { bpm, timeSignature } : undefined,
  };
}

// ── Vibration and flash patterns ────────────────────────────────────────────

/** Off; on the first beat of each bar; or on every beat. */
export type SignalLevel = 'off' | 'bars' | 'beats';

/** How a beat is signalled: a tap, a stronger tap, or a long one. */
export type Strength = 'light' | 'strong' | 'long';

/**
 * Which beats get a vibration or a flash:
 * - a long one where a new section starts, so a change is felt;
 * - the first beat of each bar stronger than the others;
 * - in the bar before a new section (and in the count-in) every beat, even
 *   at "bars", to count you in like a drummer's sticks.
 */
export function signalFor(beat: BeatInfo, level: SignalLevel): Strength | null {
  if (level === 'off') return null;
  if (!beat.countIn && beat.bar === 1 && beat.beat === 1) return 'long';
  if (beat.beat === 1) return 'strong';
  const lastBar = beat.countIn || beat.bar === beat.totalBars;
  if (level === 'beats' || lastBar) return 'light';
  return null;
}

/** How long a signal lasts (ms): never past the middle of the beat. */
export function signalMs(strength: Strength, bpm: number): number {
  const half = 30000 / bpm;
  const ms = strength === 'long' ? 220 : strength === 'strong' ? 60 : 35;
  return Math.round(Math.max(15, Math.min(ms, half)));
}

// ── Size of the section name ────────────────────────────────────────────────

/** Names longer than this go on two lines rather than getting tiny. */
export const ONE_LINE_MAX = 12;

/**
 * A font size that fits the name on one line (two for long names) across
 * its column, as big as the height allows. In cqw: the column is the whole
 * width in portrait, about half in landscape. A bold capital ≈ 0.68em wide.
 */
export function nameFontSize(name: string, landscape: boolean): string {
  const len = Math.max(3, name.trim().length);
  const perLine = len > ONE_LINE_MAX ? Math.ceil(len / 2) : len;
  const cqw = Math.min(28, 96 / (perLine * 0.68));
  const vh = landscape ? 24 : 13;
  // Rounded down: rounding up could overflow the line by a hair.
  return `min(${Math.floor(cqw * 100) / 100}cqw, ${vh}vh)`;
}

// ── Settings ────────────────────────────────────────────────────────────────

export interface VisualSettings {
  /** Visual mode was on when the player was last left. */
  open: boolean;
  /** The click and cues play out loud. Off: silent, only seen and felt. */
  sound: boolean;
  /** The whole screen pulses with the beat. */
  pulse: boolean;
  vibrate: SignalLevel;
  flash: SignalLevel;
}

export const DEFAULT_VISUAL: VisualSettings = {
  open: false,
  sound: true,
  pulse: true,
  vibrate: 'off',
  flash: 'off',
};

const KEY = 'metronom.visual';
const LEVELS: SignalLevel[] = ['off', 'bars', 'beats'];

export function loadVisualSettings(): VisualSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_VISUAL;
    const saved = JSON.parse(raw) as Partial<VisualSettings>;
    const level = (v: unknown) => (LEVELS.includes(v as SignalLevel) ? (v as SignalLevel) : 'off');
    return {
      open: saved.open === true,
      sound: saved.sound !== false,
      pulse: saved.pulse !== false,
      vibrate: level(saved.vibrate),
      flash: level(saved.flash),
    };
  } catch (e) {
    reportError(e, 'preferences.read', { key: KEY });
    return DEFAULT_VISUAL;
  }
}

export function saveVisualSettings(settings: VisualSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch (e) {
    reportError(e, 'preferences.write', { key: KEY });
  }
}
