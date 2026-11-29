import { describe, expect, it } from 'vitest';
import { CUE_WORDS } from './cueAudio';
import { getBeatsPerBar } from './types';
import {
  COUNT_IN,
  HEAR_IT_SONG,
  RING,
  RING_BEATS,
  ROAD,
  SIGNS,
  ringState,
  roadFrame,
} from './welcomeArt';

describe('road', () => {
  it('draws valid shapes however far you drive', () => {
    for (let travel = 0; travel < 500; travel += 7.3) {
      const { surface, lines, bars, signs } = roadFrame(travel);
      for (const d of [surface, lines, bars]) expect(d).toMatch(/^M[-\d. MLZhv]+Z$/);
      expect(signs).toHaveLength(SIGNS.length);
      for (const s of signs) {
        expect(s.y).toBeGreaterThan(ROAD.horizon);
        expect(s.opacity).toBeGreaterThanOrEqual(0);
        expect(s.opacity).toBeLessThanOrEqual(1);
      }
    }
  });

  it('signs never pop in or out: they fade at both ends of the road', () => {
    let previous = roadFrame(0).signs;
    for (let travel = 0; travel < 20; travel += 0.01) {
      const { signs } = roadFrame(travel);
      signs.forEach((s, i) => {
        const jumped = Math.abs(s.y - previous[i].y) > 60;
        if (jumped) expect(Math.max(s.opacity, previous[i].opacity)).toBeLessThan(0.05);
        else expect(Math.abs(s.opacity - previous[i].opacity)).toBeLessThan(0.05);
      });
      previous = signs;
    }
  });
});

describe('count-in ring', () => {
  it('fills a quarter per beat, then lands', () => {
    const quarters = (beat: number) =>
      [0, 1, 2, 3].map((q) => ringState(q * (RING.length / 4), beat));
    expect(quarters(0)).toEqual(['now', 'waiting', 'waiting', 'waiting']);
    expect(quarters(3)).toEqual(['counted', 'counted', 'counted', 'now']);
    for (let beat = 4; beat < RING_BEATS; beat++) {
      expect(new Set(quarters(beat))).toEqual(new Set(['landed']));
    }
  });

  it('"Hear it" says what the ring shows, with recorded words', () => {
    const [verse, chorus] = HEAR_IT_SONG.sections;
    expect(verse.cue?.words).toEqual(COUNT_IN);
    expect(COUNT_IN[0]).toBe(chorus.name.toLowerCase());
    for (const word of COUNT_IN) expect(CUE_WORDS).toContain(word);
    const beats = (verse.bars + chorus.bars) * getBeatsPerBar(HEAR_IT_SONG.timeSignature);
    expect(beats).toBe(RING_BEATS);
  });
});
