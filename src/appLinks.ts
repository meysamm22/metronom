/*
 * Where Segno Cue can be found. Not published yet: fill these in when it is.
 *
 * Until then, "Share Segno Cue" shares the text alone, without a link. The
 * rating prompt needs none of them: it is the stores' own, inside the app.
 */
export const APP_LINKS: {
  /** A page for everyone, e.g. with both store badges. Shared first, if set. */
  website: string | null;
  /** e.g. https://apps.apple.com/app/id0000000000 */
  appStore: string | null;
  /** e.g. https://play.google.com/store/apps/details?id=com.meysamzarei.metronom */
  playStore: string | null;
} = {
  website: null,
  appStore: null,
  playStore: null,
};
