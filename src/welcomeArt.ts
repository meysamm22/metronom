import type { Song } from './types';

/*
 * The maths behind the welcome pages' drawings, and the song they play.
 */

// ---------- Page 1: the staff as a road ----------

export const ROAD = { width: 390, height: 470, horizon: 196 };
export const SIGNS = ['Intro', 'Verse', 'Chorus', 'Bridge'];

const CENTER = ROAD.width / 2;
const DEPTH = ROAD.height - ROAD.horizon;
const NEAR = 0.92;
/** Distance between two staff lines right in front of you. */
const LINE_GAP = 54;
const SIGN_SPACING = 2.1;
const SIGN_LOOP = SIGN_SPACING * SIGNS.length;
const BAR_SPACING = 0.7;
const BAR_LOOP = BAR_SPACING * 12;

/** How far the road has bent sideways at a given point along it. */
const bend = (along: number) => Math.sin(along * 0.62) + 0.45 * Math.sin(along * 0.27 + 1);

/** A point on the road `z` ahead (1 = at your feet) after driving `travel`. */
function roadAt(z: number, travel: number) {
  // Far away, the bends fade out so the road meets the sun in a calm line.
  const fade = 1 / (1 + (z / 7) ** 2);
  return {
    x: CENTER + (150 / z) * (bend(z + travel) - bend(NEAR + travel)) * fade,
    y: ROAD.horizon + DEPTH / z,
    size: 1 / z,
  };
}

const mod = (n: number, m: number) => ((n % m) + m) % m;
const pt = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

// Evenly spaced on screen, so the curve is smooth all the way to the horizon.
const STEPS = Array.from({ length: 42 }, (_, i) => 1 / (1.09 - (i / 41) * 1.08));

/** A strip along the road, from `left` to `right` staff lines off its middle. */
function strip(travel: number, left: (size: number) => number, right: (size: number) => number) {
  const points = STEPS.map((z) => roadAt(z, travel));
  const a = points.map((p) => pt(p.x + left(p.size), p.y));
  const b = points.map((p) => pt(p.x + right(p.size), p.y)).reverse();
  return `M${a.join('L')}L${b.join('L')}Z`;
}

export interface Sign {
  x: number;
  y: number;
  scale: number;
  opacity: number;
  /** 1: the flag points right, -1: left. */
  side: 1 | -1;
}

/** Everything that moves on page 1, after driving `travel` along the road. */
export function roadFrame(travel: number) {
  const surface = strip(
    travel,
    (s) => -2.35 * LINE_GAP * s,
    (s) => 2.35 * LINE_GAP * s
  );

  // Five staff lines, thinner in the distance.
  const lines = [-2, -1, 0, 1, 2]
    .map((k) =>
      strip(
        travel,
        (s) => k * LINE_GAP * s - (0.25 + 1.1 * s),
        (s) => k * LINE_GAP * s + (0.25 + 1.1 * s)
      )
    )
    .join('');

  const bars = Array.from({ length: BAR_LOOP / BAR_SPACING }, (_, i) => {
    const p = roadAt(NEAR + mod(i * BAR_SPACING - travel, BAR_LOOP), travel);
    const half = 2 * LINE_GAP * p.size;
    const thick = 0.3 + 2 * p.size;
    return `M${pt(p.x - half, p.y)}h${(half * 2).toFixed(1)}v${thick.toFixed(1)}h${(-half * 2).toFixed(1)}Z`;
  }).join('');

  const signs = SIGNS.map((_, i): Sign => {
    const z = NEAR + mod(i * SIGN_SPACING + 1 - travel, SIGN_LOOP);
    const side = i % 2 === 0 ? 1 : -1;
    const p = roadAt(z, travel);
    const fadeIn = (NEAR + SIGN_LOOP - z) / 1.5;
    const fadeOut = (z - NEAR) / 0.35;
    return {
      x: p.x + side * 2.4 * LINE_GAP * p.size,
      y: p.y,
      // Shrinks less than the road does, so distant names stay readable.
      scale: p.size ** 0.7,
      opacity: Math.max(0, Math.min(1, fadeIn, fadeOut)),
      side,
    };
  });

  return { surface, lines, bars, signs };
}

/** How far the scenery continues past each side, for short, wide spaces. */
export const SCENERY = 220;

/** Sound-bar skyline on the horizon: lower in the middle, around the sun. */
export const SKYLINE = Array.from({ length: 94 }, (_, n) => {
  const i = n - 25;
  const x = 4 + i * 8.8;
  const fromCenter = Math.min(1, Math.abs(x - CENTER) / CENTER);
  const wave = Math.abs(Math.sin(i * 1.7) * 0.6 + Math.sin(i * 0.53 + 1) * 0.4);
  return { x, height: 6 + wave * (16 + 62 * fromCenter) };
});

// ---------- Page 2: the count-in ring ----------

/** One bar of cue, then one bar of the section it announces. */
export const COUNT_IN = ['chorus', '2', '3', '4'];
export const RING_BEATS = COUNT_IN.length * 2;
const RING_BARS = 96;

export const RING = Array.from({ length: RING_BARS }, (_, i) => ({
  angle: (i / RING_BARS) * 360,
  length: 9 + 13 * Math.abs(Math.sin(i * 0.9) * 0.55 + Math.sin(i * 2.3) * 0.45),
}));

export type RingState = 'waiting' | 'counted' | 'now' | 'landed';

/** What a bar of the ring shows on a beat (0-3: counting in, 4-7: landed). */
export function ringState(bar: number, beat: number): RingState {
  if (beat >= COUNT_IN.length) return 'landed';
  const quarter = Math.floor(bar / (RING_BARS / COUNT_IN.length));
  if (quarter === beat) return 'now';
  return quarter < beat ? 'counted' : 'waiting';
}

/** What "Hear it" plays. Its sections and beats match the ring. */
export const HEAR_IT_SONG: Song = {
  id: 'welcome',
  name: 'Welcome',
  bpm: 100,
  timeSignature: '4/4',
  sections: [
    { name: 'Verse', bars: 1, cue: { bar: 1, words: COUNT_IN } },
    { name: 'Chorus', bars: 1 },
  ],
};
