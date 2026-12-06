import { describe, expect, it } from 'vitest';
import { demoSongs } from './demoSongs';
import {
  discardWarning,
  findProblems,
  problemMessage,
  retimeCue,
  withBars,
  type SongDraft,
} from './songForm';
import type { Section } from './types';

const section = (name: string, bars = 4): Section => ({ name, bars });
const message = (name: string, sections: Section[]) =>
  problemMessage(findProblems(name, sections));

describe('what stops a song from being saved', () => {
  it('nothing, when everything has a name', () => {
    expect(message('My song', [section('Verse'), section('Chorus')])).toBeNull();
    for (const song of demoSongs) expect(message(song.name, song.sections)).toBeNull();
  });

  it.each<[string, string, Section[], string]>([
    ['a new, empty song', '', [section('')], 'To save, name your song and section 1.'],
    ['only the song name', '', [section('Verse')], 'To save, name your song.'],
    ['one section', 'Song', [section('Verse'), section('')], 'To save, name section 2.'],
    [
      'two sections',
      'Song',
      [section(''), section('Verse'), section('')],
      'To save, name sections 1 and 3.',
    ],
    [
      'the song and several sections',
      '',
      [section(''), section(''), section('Verse'), section('')],
      'To save, name your song, and sections 1, 2 and 4.',
    ],
    ['a section without bars', 'Song', [section('Verse', 0)], 'Section 1 needs at least 1 bar.'],
    [
      'names and bars',
      '',
      [section('Verse', 0), section('Chorus', NaN)],
      'To save, name your song. Sections 1 and 2 need at least 1 bar.',
    ],
  ])('%s', (_, name, sections, expected) => {
    expect(message(name, sections)).toBe(expected);
  });

  it('spaces alone are not a name', () => {
    expect(findProblems('   ', [section(' ')])).toEqual({
      songName: true,
      sectionNames: [0],
      sectionBars: [],
    });
  });
});

describe('asking before Cancel discards a song', () => {
  const empty: SongDraft = {
    name: '',
    bpm: 120,
    timeSignature: '4/4',
    sections: [section('')],
  };

  it('does not ask when nothing changed', () => {
    expect(discardWarning(empty, { ...empty }, true)).toBeNull();
    for (const song of demoSongs) {
      expect(discardWarning(song, structuredClone(song), false)).toBeNull();
    }
  });

  it.each<[string, Partial<SongDraft>]>([
    ['the name', { name: 'My song' }],
    ['the tempo', { bpm: 121 }],
    ['the time signature', { timeSignature: '3/4' }],
    ['a section name', { sections: [section('Verse')] }],
    ['the bars', { sections: [section('', 8)] }],
    ['an added section', { sections: [section(''), section('')] }],
    [
      'a cue',
      { sections: [{ ...section(''), cue: { bar: 4, words: ['verse', '2', '3', '4'] } }] },
    ],
  ])('asks after changing %s', (_, change) => {
    expect(discardWarning(empty, { ...empty, ...change }, true)).toMatch(/^This song/);
    expect(discardWarning(empty, { ...empty, ...change }, false)).toMatch(/^Your changes/);
  });

  it('asks after changing only a cue word, its bar or the order of sections', () => {
    const cue = (bar: number, word: string) => ({
      ...section('Verse'),
      cue: { bar, words: [word, '2', '3', '4'] },
    });
    const before = { ...empty, sections: [cue(4, 'chorus'), section('Chorus')] };
    const ask = (sections: Section[]) =>
      discardWarning(before, { ...before, sections }, false) !== null;
    expect(ask([cue(4, 'bridge'), section('Chorus')])).toBe(true);
    expect(ask([cue(3, 'chorus'), section('Chorus')])).toBe(true);
    expect(ask([section('Chorus'), cue(4, 'chorus')])).toBe(true);
  });

  it('does not ask when every change was undone, such as a cue turned on and off', () => {
    const now = { ...empty, sections: [{ ...section(''), cue: undefined }] };
    expect(discardWarning(empty, now, true)).toBeNull();
  });
});

describe('changing a section', () => {
  const cued = (bars: number, cueBar: number): Section => ({
    name: 'Verse',
    bars,
    cue: { bar: cueBar, words: ['chorus', '2', '3', '4'] },
  });

  it('a cue on the last bar stays on the last bar', () => {
    expect(withBars(cued(8, 8), 12).cue?.bar).toBe(12);
    expect(withBars(cued(8, 8), 4).cue?.bar).toBe(4);
  });

  it('any other cue keeps its bar, but never past the end', () => {
    expect(withBars(cued(8, 3), 12).cue?.bar).toBe(3);
    expect(withBars(cued(8, 6), 4).cue?.bar).toBe(4);
  });

  it('length stays between 1 and 99', () => {
    expect(withBars(section('A'), 0).bars).toBe(1);
    expect(withBars(section('A'), NaN).bars).toBe(1);
    expect(withBars(section('A'), 250).bars).toBe(99);
  });

  it('a new time signature gives new counts but keeps what the cue announces', () => {
    expect(retimeCue(cued(8, 8), '3/4').cue?.words).toEqual(['chorus', '2', '3']);
    expect(retimeCue(cued(8, 8), '7/8').cue?.words).toEqual(['chorus', '-', '2', '-', '3', '-', '-']);
    expect(retimeCue(section('A'), '3/4')).toEqual(section('A'));
  });

  it('Cancel asks after a section gets its own tempo or meter', () => {
    const before: SongDraft = { name: 'S', bpm: 120, timeSignature: '4/4', sections: [section('A')] };
    for (const own of [{ bpm: 90 }, { timeSignature: '3/4' as const }]) {
      const now = { ...before, sections: [{ ...section('A'), ...own }] };
      expect(discardWarning(before, now, false)).not.toBeNull();
    }
  });
});
