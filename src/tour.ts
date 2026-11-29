export interface TourStep {
  /** Matches a `data-tour` attribute on the element to point at. */
  target: string;
  title: string;
  text: string;
  /** The user taps the element itself to go on (Next taps it for them). */
  tap?: boolean;
  /** Shows the "chorus 2 3 4 → Chorus" example under the text. */
  cueExample?: boolean;
}

/** Keep it short: one idea per step. */
export const TOUR_STEPS: TourStep[] = [
  {
    target: 'new-song',
    title: 'Add a song',
    text: 'Every song starts here. Tap + New song.',
    tap: true,
  },
  {
    target: 'song-info',
    title: 'Name it, set the tempo',
    text: 'Drag the slider, tap the number to type it, or tap along with Tap tempo.',
  },
  {
    target: 'time-signature',
    title: 'Pick the time signature',
    text: 'Small numbers like 2+2+3 show how the beats are grouped. Each group starts with an accent.',
  },
  {
    target: 'section',
    title: 'Map out the sections',
    text: 'Name each part and set how many bars it lasts. The round + button adds the next one.',
  },
  {
    target: 'add-cue',
    title: 'Now the magic: a cue',
    text: 'A cue is a voice that tells you what comes next, before it starts. Tap + Add cue.',
    tap: true,
  },
  {
    target: 'cue-settings',
    title: 'Announce what’s next',
    text: 'Keep the cue on the last bar, and choose the section that comes next as its voice. Once the song and its sections have names, tap Save.',
    cueExample: true,
  },
];

export interface Box {
  top: number;
  height: number;
}

export interface Screen {
  height: number;
  /** Space taken by the notch and the home bar. */
  safeTop: number;
  safeBottom: number;
}

const GAP = 18;
const MARGIN = 12;

/**
 * Where the tour card goes: below the highlighted element if it fits, else
 * above it, else at the bottom of the screen. Centered with no element.
 */
export function cardTop(target: Box | null, cardHeight: number, screen: Screen): number {
  const min = screen.safeTop + MARGIN;
  const max = screen.height - screen.safeBottom - MARGIN - cardHeight;
  if (!target) return Math.max(min, (screen.height - cardHeight) / 2);

  // Each needs both checks: the element itself can be off screen.
  const fits = (top: number) => top >= min && top <= max;
  const below = target.top + target.height + GAP;
  if (fits(below)) return below;
  const above = target.top - GAP - cardHeight;
  if (fits(above)) return above;
  return Math.max(min, max);
}
