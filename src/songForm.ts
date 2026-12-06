import { defaultCueWords, SILENT_CUE } from './types';
import type { Section, Song, TimeSignature } from './types';

/** What the song editor edits. */
export type SongDraft = Omit<Song, 'id'>;

/**
 * What to ask before closing the editor without saving, or null if nothing
 * would be lost: nothing changed, or every change was undone.
 */
export function discardWarning(
  before: SongDraft,
  now: SongDraft,
  isNew: boolean
): string | null {
  const content = ({ name, bpm, timeSignature, sections }: SongDraft) =>
    JSON.stringify([
      name,
      bpm,
      timeSignature,
      // A cue that was turned off again is the same as none.
      sections.map((s) => [s.name, s.bars, s.timeSignature, s.bpm, s.cue?.bar, s.cue?.words]),
    ]);
  if (content(before) === content(now)) return null;
  return isNew
    ? "This song hasn't been saved. Discard it?"
    : "Your changes to this song haven't been saved. Discard them?";
}

/**
 * A cue has one word per beat, so a new time signature needs new counts. The
 * voice word (what it announces) is kept.
 */
export function retimeCue(section: Section, ts: TimeSignature): Section {
  if (!section.cue) return section;
  const first = section.cue.words[0];
  const voice = first && first !== SILENT_CUE ? first : 'verse';
  return { ...section, cue: { ...section.cue, words: defaultCueWords(ts, voice) } };
}

/**
 * A new length for a section. A cue on the last bar stays on the last bar, as
 * that's where it announces the next section; no cue is left past the end.
 */
export function withBars(section: Section, bars: number): Section {
  const length = Math.min(99, Math.max(1, Math.round(bars) || 1));
  const { cue } = section;
  if (!cue) return { ...section, bars: length };
  const onLast = cue.bar === section.bars;
  return {
    ...section,
    bars: length,
    cue: { ...cue, bar: onLast ? length : Math.min(cue.bar, length) },
  };
}

/** What stops a song from being saved. Sections are 0-based indices. */
export interface SongProblems {
  songName: boolean;
  sectionNames: number[];
  sectionBars: number[];
}

export function findProblems(name: string, sections: Section[]): SongProblems {
  const where = (bad: (s: Section) => boolean) =>
    sections.flatMap((s, i) => (bad(s) ? [i] : []));
  return {
    songName: !name.trim(),
    sectionNames: where((s) => !s.name.trim()),
    // The form doesn't allow this, but a synced song could have it.
    sectionBars: where((s) => !(s.bars >= 1)),
  };
}

/** "a", "a and b", "a, b and c" */
function list(items: string[]): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** "section 2", "sections 1, 2 and 4": numbered as in the editor. */
function sectionList(indices: number[]): string {
  return `section${indices.length > 1 ? 's' : ''} ${list(indices.map((i) => String(i + 1)))}`;
}

/** Tells the user what to fix, or null if the song can be saved. */
export function problemMessage(problems: SongProblems): string | null {
  const { songName, sectionNames, sectionBars } = problems;
  const sentences: string[] = [];

  if (songName || sectionNames.length) {
    const what = [
      ...(songName ? ['your song'] : []),
      ...(sectionNames.length ? [sectionList(sectionNames)] : []),
    ];
    // "your song, and sections 1 and 2" reads better than two plain "and"s.
    const joined = what.join(sectionNames.length > 1 ? ', and ' : ' and ');
    sentences.push(`To save, name ${joined}.`);
  }
  if (sectionBars.length) {
    const s = sectionList(sectionBars);
    const verb = sectionBars.length > 1 ? 'need' : 'needs';
    sentences.push(`${s[0].toUpperCase()}${s.slice(1)} ${verb} at least 1 bar.`);
  }
  return sentences.length ? sentences.join(' ') : null;
}
