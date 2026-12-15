import { generateId, type Setlist, type Song } from './types';
import { formatDuration, songSeconds } from './playback';

/*
 * Setlists only point at songs: removing a song from one never deletes it,
 * and the same song can be in several.
 */

export function newSetlist(name: string): Setlist {
  return { id: generateId(), name: name.trim(), songIds: [], createdAt: Date.now() };
}

/** The setlist's songs in its order, skipping ones that were deleted. */
export function songsOf(setlist: Setlist, songs: Song[]): Song[] {
  const byId = new Map(songs.map((s) => [s.id, s]));
  return setlist.songIds.flatMap((id) => byId.get(id) ?? []);
}

/**
 * Adds a song at the end: a setlist is a running order, so tapping songs one
 * after another builds the set in that order.
 */
export const withSong = (setlist: Setlist, songId: string): Setlist =>
  setlist.songIds.includes(songId)
    ? setlist
    : { ...setlist, songIds: [...setlist.songIds, songId] };

export const withoutSong = (setlist: Setlist, songId: string): Setlist => ({
  ...setlist,
  songIds: setlist.songIds.filter((id) => id !== songId),
});

/** "4 songs · 12:30" */
export function setlistSummary(songs: Song[]): string {
  const count = `${songs.length} song${songs.length === 1 ? '' : 's'}`;
  if (!songs.length) return count;
  return `${count} · ${formatDuration(songs.reduce((t, s) => t + songSeconds(s), 0))}`;
}
