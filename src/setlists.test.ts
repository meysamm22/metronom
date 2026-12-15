import { describe, expect, it } from 'vitest';
import { newSetlist, setlistSummary, songsOf, withSong, withoutSong } from './setlists';
import type { Song } from './types';

const song = (id: string, bars = 4): Song => ({
  id,
  name: id,
  bpm: 120,
  timeSignature: '4/4',
  sections: [{ name: 'A', bars }],
});

describe('setlists', () => {
  it('a new one is named, trimmed and empty', () => {
    const s = newSetlist('  Friday gig ');
    expect(s.name).toBe('Friday gig');
    expect(s.songIds).toEqual([]);
    expect(newSetlist('x').id).not.toBe(s.id);
  });

  it('songs are added at the end, once, in the order tapped', () => {
    let s = newSetlist('Gig');
    for (const id of ['c', 'a', 'c', 'b']) s = withSong(s, id);
    expect(s.songIds).toEqual(['c', 'a', 'b']);
    expect(withoutSong(s, 'a').songIds).toEqual(['c', 'b']);
  });

  it('shows its songs in its own order, skipping deleted ones', () => {
    const s = { ...newSetlist('Gig'), songIds: ['b', 'gone', 'a'] };
    expect(songsOf(s, [song('a'), song('b')]).map((x) => x.id)).toEqual(['b', 'a']);
  });

  it('summary: count and total length', () => {
    expect(setlistSummary([])).toBe('0 songs');
    // 4 bars of 4/4 at 120 = 8 s; 30 bars = 60 s
    expect(setlistSummary([song('a')])).toBe('1 song · 0:08');
    expect(setlistSummary([song('a', 30), song('b', 30)])).toBe('2 songs · 2:00');
  });
});
