import { Capacitor, registerPlugin } from '@capacitor/core';
import { APP_LINKS } from './appLinks';
import { reportError } from './report';

/*
 * Store ratings and sharing the app.
 *
 * The rating prompt is the stores' own (Apple requires it; no custom "Do you
 * like us?" screen first). The system decides whether it really shows: at
 * most 3 times a year on iOS, and rarely on Android. So asking can't annoy,
 * but asking at the wrong moment can: never during a song or between songs
 * on stage, only when someone goes back to their song list.
 */

interface AppFeedbackPlugin {
  requestReview(): Promise<void>;
  share(options: { title: string; text: string; url?: string }): Promise<{ shared: boolean }>;
}

const Native = registerPlugin<AppFeedbackPlugin>('AppFeedback');

// ── When to ask for a rating ────────────────────────────────────────────────

/** A song played to the end, or for at least this long, counts as a play. */
export const PLAY_MIN_SECONDS = 30;
/** Asked for the first time after this many plays. */
export const FIRST_ASK_PLAYS = 3;
/** Asked again only this long after, and after this many more plays. */
export const ASK_AGAIN_DAYS = 120;
export const ASK_AGAIN_PLAYS = 10;

const KEY = 'metronom.review';
const DAY = 24 * 60 * 60 * 1000;

interface ReviewState {
  plays: number;
  /** When it was last asked (ms), and at how many plays. */
  askedAt?: number;
  askedAtPlays?: number;
}

function load(): ReviewState {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReviewState>;
    return {
      plays: Number.isFinite(saved.plays) ? Number(saved.plays) : 0,
      askedAt: typeof saved.askedAt === 'number' ? saved.askedAt : undefined,
      askedAtPlays: typeof saved.askedAtPlays === 'number' ? saved.askedAtPlays : undefined,
    };
  } catch (e) {
    reportError(e, 'preferences.read', { key: KEY });
    return { plays: 0 };
  }
}

function save(state: ReviewState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    reportError(e, 'preferences.write', { key: KEY });
  }
}

/** Call when playing stops: counts it if the song ended or ran long enough. */
export function recordPlay(seconds: number, finished: boolean): void {
  if (!finished && seconds < PLAY_MIN_SECONDS) return;
  const state = load();
  save({ ...state, plays: state.plays + 1 });
}

export function shouldAskForReview(now = Date.now()): boolean {
  const { plays, askedAt, askedAtPlays } = load();
  if (askedAt === undefined) return plays >= FIRST_ASK_PLAYS;
  return now - askedAt >= ASK_AGAIN_DAYS * DAY && plays - (askedAtPlays ?? 0) >= ASK_AGAIN_PLAYS;
}

/**
 * Asks for a rating if it's time. Call when someone is back on the song
 * list, never while playing. Only on the phone apps: the web has no store.
 */
export function maybeAskForReview(now = Date.now()): void {
  if (!Capacitor.isNativePlatform() || !shouldAskForReview(now)) return;
  const state = load();
  save({ ...state, askedAt: now, askedAtPlays: state.plays });
  Native.requestReview().catch((e) => reportError(e, 'feedback.review'));
}

// ── Sharing the app ─────────────────────────────────────────────────────────

export const SHARE_TITLE = 'Segno Cue';
export const SHARE_TEXT =
  'Segno Cue: a cue and metronome app for musicians. It counts you into every section, so the whole band stays together.';

/** The link to share: the website, else this phone's store. None until published. */
export function shareUrl(platform = Capacitor.getPlatform()): string | undefined {
  const store = platform === 'android' ? APP_LINKS.playStore : APP_LINKS.appStore;
  return APP_LINKS.website ?? store ?? undefined;
}

/** Opens the phone's share sheet. Resolves false if it couldn't, or was closed. */
export async function shareApp(): Promise<boolean> {
  const url = shareUrl();
  try {
    if (Capacitor.isNativePlatform()) {
      return (await Native.share({ title: SHARE_TITLE, text: SHARE_TEXT, url })).shared;
    }
    if (typeof navigator !== 'undefined' && navigator.share) {
      await navigator.share({ title: SHARE_TITLE, text: SHARE_TEXT, url });
      return true;
    }
    return false;
  } catch (e) {
    // Closing the browser's share sheet throws AbortError: not a failure.
    if (e instanceof DOMException && e.name === 'AbortError') return false;
    reportError(e, 'feedback.share');
    return false;
  }
}
