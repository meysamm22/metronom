import { SECTION_NAMES } from './cueAudio';
import type { CueWord } from './cueAudio';
import {
  defaultCueWords,
  getBeatsPerBar,
  type Section,
  type Song,
  type TimeSignature,
} from './types';

/*
 * How a song plays: each section's own tempo and time signature, where a
 * performance starts, and the count-in before a section in the middle.
 */

/** The song settings sections fall back on. */
type SongTiming = Pick<Song, 'bpm' | 'timeSignature'>;

export const sectionMeter = (song: SongTiming, section: Section): TimeSignature =>
  section.timeSignature ?? song.timeSignature;

/** Clicks per whole note: 4 for x/4, 8 for x/8. */
const clickUnit = (ts: TimeSignature) => Number(ts.split('/')[1]) || 4;

/**
 * A section's tempo in its own clicks. Without its own tempo it keeps the
 * song's pulse: a 7/8 section in a 4/4 song at 120 clicks eighths at 240, so
 * the band doesn't suddenly play at half speed.
 */
export function sectionBpm(song: SongTiming, section: Section): number {
  if (section.bpm) return section.bpm;
  return (song.bpm * clickUnit(sectionMeter(song, section))) / clickUnit(song.timeSignature);
}

export const hasOwnTiming = (section: Section) =>
  section.timeSignature !== undefined || section.bpm !== undefined;

/** "3/4 · 90 BPM": BPM rounded for display (a kept pulse can be fractional). */
export const timingLabel = (bpm: number, ts: TimeSignature) =>
  `${ts} · ${Math.round(bpm)} BPM`;

export interface PlayStep {
  /** Index in song.sections; for a count-in, the section it leads into. */
  index: number;
  section: Section;
  bpm: number;
  timeSignature: TimeSignature;
  countIn: boolean;
}

/** The section's name as one of the recorded voice words, if it is one. */
function spokenName(name: string): CueWord | undefined {
  const word = name.trim().split(/[\s\d-]+/)[0]?.toLowerCase();
  return SECTION_NAMES.find((w) => w === word);
}

/**
 * What the count-in bar says before section `index`. Best is the cue that
 * already announces it (the previous section's, on its last bar), then the
 * section's own name ("chorus, 2, 3, 4"), then plain counting ("1, 2, 3, 4").
 */
export function countInWords(song: Song, index: number): string[] {
  const target = song.sections[index];
  const ts = sectionMeter(song, target);
  const before = song.sections[index - 1];
  if (
    before?.cue &&
    before.cue.bar === before.bars &&
    before.cue.words.length === getBeatsPerBar(ts)
  ) {
    return before.cue.words;
  }
  return defaultCueWords(ts, spokenName(target.name) ?? '1');
}

/** What plays, starting at section `from`, optionally with a count-in bar. */
export function playPlan(song: Song, from = 0, countIn = false): PlayStep[] {
  const start = Math.min(Math.max(0, from), song.sections.length - 1);
  const steps: PlayStep[] = song.sections.slice(start).map((section, i) => ({
    index: start + i,
    section,
    bpm: sectionBpm(song, section),
    timeSignature: sectionMeter(song, section),
    countIn: false,
  }));
  if (countIn && steps.length) {
    const first = steps[0];
    steps.unshift({
      ...first,
      countIn: true,
      section: {
        name: 'Count-in',
        bars: 1,
        cue: { bar: 1, words: countInWords(song, start) },
      },
    });
  }
  return steps;
}

/** How long the song plays from section `from` to the end, in seconds. */
export function songSeconds(song: Song, from = 0): number {
  return playPlan(song, from).reduce(
    (sum, step) => sum + (step.section.bars * getBeatsPerBar(step.timeSignature) * 60) / step.bpm,
    0
  );
}

export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** For the song list: "120 BPM", or "90–140 BPM" when sections differ. */
export function songTempoLabel(song: Song): string {
  const all = song.sections.map((s) => Math.round(sectionBpm(song, s)));
  const lo = Math.min(song.bpm, ...all);
  const hi = Math.max(song.bpm, ...all);
  return lo === hi ? `${lo} BPM` : `${lo}–${hi} BPM`;
}

/** For the song list: "4/4", or "4/4 + 7/8" when sections differ. */
export function songMeterLabel(song: Song): string {
  return [...new Set([song.timeSignature, ...song.sections.map((s) => sectionMeter(song, s))])].join(
    ' + '
  );
}
