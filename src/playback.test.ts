import { describe, expect, it } from 'vitest';
import {
  countInWords,
  formatDuration,
  playPlan,
  sectionBpm,
  sectionMeter,
  songMeterLabel,
  songSeconds,
  songTempoLabel,
} from './playback';
import type { Section, Song } from './types';

const song = (sections: Section[], bpm = 120, timeSignature: Song['timeSignature'] = '4/4'): Song => ({
  id: 's',
  name: 'Song',
  bpm,
  timeSignature,
  sections,
});

describe("a section's tempo and time signature", () => {
  it('follow the song unless the section has its own', () => {
    const s = song([{ name: 'Verse', bars: 4 }, { name: 'Bridge', bars: 4, timeSignature: '3/4', bpm: 90 }]);
    expect(s.sections.map((x) => [sectionMeter(s, x), sectionBpm(s, x)])).toEqual([
      ['4/4', 120],
      ['3/4', 90],
    ]);
  });

  it('keep the pulse when only the meter changes: eighths go twice as fast', () => {
    const s = song([{ name: 'Odd', bars: 2, timeSignature: '7/8' }]);
    expect(sectionBpm(s, s.sections[0])).toBe(240);
    const back = song([{ name: 'Straight', bars: 2, timeSignature: '4/4' }], 140, '6/8');
    expect(sectionBpm(back, back.sections[0])).toBe(70);
  });

  it('an own tempo always wins', () => {
    const s = song([{ name: 'Odd', bars: 2, timeSignature: '7/8', bpm: 200 }]);
    expect(sectionBpm(s, s.sections[0])).toBe(200);
  });
});

describe('starting mid-song', () => {
  const s = song([
    { name: 'Intro', bars: 2 },
    { name: 'Verse 1', bars: 8, cue: { bar: 8, words: ['chorus', '2', '3', '4'] } },
    { name: 'Chorus', bars: 4, timeSignature: '3/4', bpm: 96 },
    { name: 'Coda thing', bars: 2 },
  ]);

  it('plays from that section to the end', () => {
    expect(playPlan(s, 2).map((p) => [p.index, p.section.name])).toEqual([
      [2, 'Chorus'],
      [3, 'Coda thing'],
    ]);
  });

  it('a count-in is one bar in the target section’s tempo and meter', () => {
    const [countIn, first] = playPlan(s, 2, true);
    expect(countIn).toMatchObject({ index: 2, countIn: true, bpm: 96, timeSignature: '3/4' });
    expect(countIn.section.bars).toBe(1);
    expect(first.countIn).toBe(false);
  });

  it('the count-in says the cue that announces the section, when it fits the bar', () => {
    const fits = song([
      { name: 'Verse', bars: 8, cue: { bar: 8, words: ['chorus', '2', '3', '4'] } },
      { name: 'Chorus', bars: 4 },
    ]);
    expect(countInWords(fits, 1)).toEqual(['chorus', '2', '3', '4']);
  });

  it('otherwise the section’s own name, if there’s a recording for it', () => {
    // The verse's cue is 4 beats but the 3/4 chorus has 3.
    expect(countInWords(s, 2)).toEqual(['chorus', '2', '3']);
    expect(countInWords(s, 1)).toEqual(['verse', '2', '3', '4']);
  });

  it('otherwise plain counting', () => {
    expect(countInWords(s, 3)).toEqual(['1', '2', '3', '4']);
  });

  it('a start beyond the song plays the last section', () => {
    expect(playPlan(s, 99).map((p) => p.index)).toEqual([3]);
  });
});

describe('labels', () => {
  const s = song([
    { name: 'A', bars: 4 },
    { name: 'B', bars: 2, timeSignature: '7/8' },
    { name: 'C', bars: 2, bpm: 90 },
  ]);

  it('tempo and meter ranges for the song list', () => {
    expect(songTempoLabel(s)).toBe('90–240 BPM');
    expect(songMeterLabel(s)).toBe('4/4 + 7/8');
    expect(songTempoLabel(song([{ name: 'A', bars: 4 }]))).toBe('120 BPM');
    expect(songMeterLabel(song([{ name: 'A', bars: 4 }]))).toBe('4/4');
  });

  it('how long the song plays', () => {
    // 4 bars of 4 at 120 = 8 s; 2 bars of 7 eighths at 240 = 3.5 s; 2 × 4 at 90 = 5.33 s
    expect(songSeconds(s)).toBeCloseTo(8 + 3.5 + 16 / 3, 6);
    expect(songSeconds(s, 2)).toBeCloseTo(16 / 3, 6);
    expect(formatDuration(65.4)).toBe('1:05');
    expect(formatDuration(3)).toBe('0:03');
  });
});
