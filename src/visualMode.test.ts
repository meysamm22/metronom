import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countdown,
  DEFAULT_VISUAL,
  END_COLOR,
  loadVisualSettings,
  nameFontSize,
  saveVisualSettings,
  sectionColor,
  signalFor,
  signalMs,
  type SignalLevel,
} from './visualMode';
import { setReporter, type Report } from './report';
import type { BeatInfo, Song } from './types';

const song: Song = {
  id: 's',
  name: 'Song',
  bpm: 120,
  timeSignature: '4/4',
  sections: [
    { name: 'Verse', bars: 4 },
    { name: 'Chorus', bars: 2 },
    { name: 'Bridge', bars: 2, timeSignature: '3/4', bpm: 90 },
  ],
};

function beat(over: Partial<BeatInfo>): BeatInfo {
  return {
    sectionIndex: 0,
    countIn: false,
    bpm: 120,
    timeSignature: '4/4',
    sectionName: 'Verse',
    bar: 1,
    totalBars: 4,
    beat: 1,
    totalBeats: 4,
    isAccent: true,
    ...over,
  };
}

describe('section colours', () => {
  it('are the same for the same kind of section, whatever it is called exactly', () => {
    expect(sectionColor('Chorus 2')).toBe(sectionColor('chorus'));
    expect(sectionColor('Final Chorus ')).not.toBe(sectionColor('Chorus')); // starts with "final"
    expect(sectionColor('Verse 1')).toBe(sectionColor('VERSE'));
    expect(sectionColor('Refrain')).toBe(sectionColor('Chorus'));
  });

  it('tell a pre-chorus from a chorus, and verses from bridges and solos', () => {
    const colors = ['Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Solo', 'Intro', 'Break'].map(
      (n) => sectionColor(n).main
    );
    expect(new Set(colors).size).toBe(colors.length);
  });

  it('give any other name a steady colour of its own', () => {
    expect(sectionColor('Shout section')).toEqual(sectionColor('Shout section'));
    expect(sectionColor('Shout section').main).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('the countdown', () => {
  it('names the next section and counts bars, this one included', () => {
    expect(countdown(song, beat({ bar: 2 }))).toMatchObject({
      target: 'Chorus',
      isEnd: false,
      barsLeft: 3,
      lastBar: false,
      change: undefined,
    });
  });

  it('counts beats on the last bar: 4, 3, 2, 1', () => {
    const left = [1, 2, 3, 4].map((b) => countdown(song, beat({ bar: 4, beat: b })).beatsLeft);
    expect(left).toEqual([4, 3, 2, 1]);
    expect(countdown(song, beat({ bar: 4 })).lastBar).toBe(true);
  });

  it('warns when the next section has another tempo or meter', () => {
    const c = countdown(song, beat({ sectionIndex: 1, sectionName: 'Chorus', totalBars: 2 }));
    expect(c.target).toBe('Bridge');
    expect(c.change).toEqual({ bpm: 90, timeSignature: '3/4' });
  });

  it('counts down to the end in the last section', () => {
    const c = countdown(song, beat({ sectionIndex: 2, bar: 2, totalBars: 2, beat: 2, totalBeats: 3, timeSignature: '3/4', bpm: 90 }));
    expect(c).toMatchObject({ target: 'End', isEnd: true, color: END_COLOR, lastBar: true, beatsLeft: 2 });
  });

  it('during a count-in, counts down to the section it leads into', () => {
    const c = countdown(song, beat({ sectionIndex: 1, countIn: true, totalBars: 1, beat: 2 }));
    expect(c).toMatchObject({ target: 'Chorus', lastBar: true, beatsLeft: 3, change: undefined });
  });
});

describe('vibration and flash patterns', () => {
  /** One section of 3 bars of 4/4 after a first one, at a level: each beat's signal. */
  const pattern = (level: SignalLevel) =>
    [1, 2, 3].flatMap((bar) =>
      [1, 2, 3, 4].map((b) => signalFor(beat({ sectionIndex: 1, bar, totalBars: 3, beat: b }), level))
    );
  const L = 'light', S = 'strong', LONG = 'long', _ = null;

  it('"each bar": a long one where a section starts, beat 1 of each bar, and every beat of the last bar', () => {
    expect(pattern('bars')).toEqual([LONG, _, _, _, S, _, _, _, S, L, L, L]);
  });

  it('"each beat": every beat, beat 1 stronger', () => {
    expect(pattern('beats')).toEqual([LONG, L, L, L, S, L, L, L, S, L, L, L]);
  });

  it('"off": nothing', () => {
    expect(pattern('off').every((s) => s === null)).toBe(true);
  });

  it('every beat of a count-in, which is no section start', () => {
    const count = [1, 2, 3, 4].map((b) => signalFor(beat({ countIn: true, totalBars: 1, beat: b }), 'bars'));
    expect(count).toEqual([S, L, L, L]);
  });

  it('never last past the middle of the beat, even very fast', () => {
    expect(signalMs('long', 120)).toBe(220);
    expect(signalMs('long', 300)).toBe(100);
    expect(signalMs('light', 120)).toBe(35);
    expect(signalMs('strong', 1000)).toBe(30);
  });
});

describe('the section name', () => {
  const cqw = (name: string, landscape = false) => Number(/min\(([\d.]+)cqw/.exec(nameFontSize(name, landscape))![1]);
  const vh = (name: string, landscape = false) => Number(/([\d.]+)vh\)/.exec(nameFontSize(name, landscape))![1]);

  it('fits its column on one line, the longer the smaller', () => {
    expect(cqw('Chorus')).toBeGreaterThan(cqw('Pre-chorus'));
    for (const name of ['Chorus', 'Pre-chorus', 'Instrumental']) {
      expect(cqw(name) * 0.68 * name.length).toBeLessThanOrEqual(96);
    }
  });

  it('is capped for short names, and by the height in landscape', () => {
    expect(cqw('A')).toBe(28);
    expect(vh('Chorus', true)).toBeGreaterThan(vh('Chorus'));
  });

  it('goes on two lines for long names rather than shrinking to nothing', () => {
    expect(cqw('Instrumental break 2')).toBeGreaterThan(cqw('Instrumental'));
  });
});

describe('Visual mode settings', () => {
  let reports: Report[];
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    reports = [];
    setReporter((r) => reports.push(r));
  });

  it('start with the click out loud and nothing else on', () => {
    expect(loadVisualSettings()).toEqual(DEFAULT_VISUAL);
    expect(DEFAULT_VISUAL).toMatchObject({ open: false, sound: true, vibrate: 'off', flash: 'off' });
  });

  it('are kept', () => {
    const mine = { open: true, sound: false, pulse: false, vibrate: 'beats', flash: 'bars' } as const;
    saveVisualSettings(mine);
    expect(loadVisualSettings()).toEqual(mine);
  });

  it('fall back on the defaults for anything unknown, or a broken value', () => {
    localStorage.setItem('metronom.visual', JSON.stringify({ vibrate: 'loud', sound: 'x' }));
    expect(loadVisualSettings()).toEqual(DEFAULT_VISUAL);
    localStorage.setItem('metronom.visual', '{oops');
    expect(loadVisualSettings()).toEqual(DEFAULT_VISUAL);
    expect(reports.map((r) => r.where)).toEqual(['preferences.read']);
  });
});
