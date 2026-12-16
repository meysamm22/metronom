import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Report } from './report';

const env = vi.hoisted(() => ({
  platform: 'ios',
  calls: [] as { method: string; options?: unknown }[],
  shareResult: Promise.resolve({ shared: true }) as Promise<{ shared: boolean }>,
  links: { website: null, appStore: null, playStore: null } as Record<string, string | null>,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => env.platform,
    isNativePlatform: () => env.platform !== 'web',
  },
  registerPlugin: () => ({
    requestReview: () => {
      env.calls.push({ method: 'requestReview' });
      return Promise.resolve();
    },
    share: (options: unknown) => {
      env.calls.push({ method: 'share', options });
      return env.shareResult;
    },
  }),
}));
vi.mock('./appLinks', () => ({ APP_LINKS: env.links }));

const DAY = 24 * 60 * 60 * 1000;

async function load() {
  vi.resetModules();
  const feedback = await import('./appFeedback');
  const reports: Report[] = [];
  (await import('./report')).setReporter((r) => reports.push(r));
  return { ...feedback, reports };
}

beforeEach(() => {
  env.platform = 'ios';
  env.calls = [];
  env.shareResult = Promise.resolve({ shared: true });
  env.links.website = env.links.appStore = env.links.playStore = null;
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

const reviews = () => env.calls.filter((c) => c.method === 'requestReview').length;

describe('asking for a store rating', () => {
  it('waits for 3 plays: songs played to the end, or for 30 seconds', async () => {
    const { recordPlay, maybeAskForReview } = await load();
    recordPlay(5, false); // tried a few bars: not a play
    recordPlay(29, false);
    recordPlay(12, true); // a short song, played to the end
    recordPlay(31, false); // a section rehearsed, then stopped
    maybeAskForReview();
    expect(reviews()).toBe(0);
    recordPlay(200, true);
    maybeAskForReview();
    expect(reviews()).toBe(1);
  });

  it('asks once, not every time after', async () => {
    const { recordPlay, maybeAskForReview } = await load();
    for (let i = 0; i < 3; i++) recordPlay(60, true);
    const now = Date.UTC(2026, 0, 1);
    maybeAskForReview(now);
    for (let i = 0; i < 20; i++) recordPlay(60, true);
    maybeAskForReview(now + 30 * DAY);
    expect(reviews()).toBe(1);
  });

  it('asks again only after 4 months and 10 more plays', async () => {
    const { recordPlay, maybeAskForReview } = await load();
    for (let i = 0; i < 3; i++) recordPlay(60, true);
    const now = Date.UTC(2026, 0, 1);
    maybeAskForReview(now);

    maybeAskForReview(now + 200 * DAY); // long enough, but not used since
    expect(reviews()).toBe(1);
    for (let i = 0; i < 10; i++) recordPlay(60, true);
    maybeAskForReview(now + 100 * DAY); // used, but too soon
    expect(reviews()).toBe(1);
    maybeAskForReview(now + 121 * DAY);
    expect(reviews()).toBe(2);
  });

  it('never in a browser: there is no store there', async () => {
    env.platform = 'web';
    const { recordPlay, maybeAskForReview } = await load();
    for (let i = 0; i < 5; i++) recordPlay(60, true);
    maybeAskForReview();
    expect(reviews()).toBe(0);
  });

  it('starts over from a broken saved value, and reports it', async () => {
    localStorage.setItem('metronom.review', '{oops');
    const { recordPlay, shouldAskForReview, reports } = await load();
    expect(shouldAskForReview()).toBe(false);
    expect(reports.map((r) => r.where)).toEqual(['preferences.read']);
    expect(() => recordPlay(60, true)).not.toThrow();
  });
});

describe('sharing the app', () => {
  it('shares the text alone while there is no published link', async () => {
    const { shareApp, SHARE_TEXT } = await load();
    expect(await shareApp()).toBe(true);
    expect(env.calls).toEqual([
      { method: 'share', options: { title: 'Segno Cue', text: SHARE_TEXT, url: undefined } },
    ]);
  });

  it('shares the website if there is one, else this phone’s store', async () => {
    env.links.appStore = 'https://apps.apple.com/app/id1';
    env.links.playStore = 'https://play.google.com/store/apps/details?id=x';
    const { shareUrl } = await load();
    expect(shareUrl('ios')).toBe('https://apps.apple.com/app/id1');
    expect(shareUrl('android')).toBe('https://play.google.com/store/apps/details?id=x');
    env.links.website = 'https://example.com/segno';
    expect(shareUrl('android')).toBe('https://example.com/segno');
  });

  it('reports a share sheet that fails to open', async () => {
    env.shareResult = Promise.reject(new Error('no activity'));
    const { shareApp, reports } = await load();
    expect(await shareApp()).toBe(false);
    expect(reports.map((r) => r.where)).toEqual(['feedback.share']);
  });

  it('in a browser, closing the share sheet is not an error', async () => {
    env.platform = 'web';
    vi.stubGlobal('navigator', {
      share: () => Promise.reject(new DOMException('closed', 'AbortError')),
    });
    const { shareApp, reports } = await load();
    expect(await shareApp()).toBe(false);
    expect(reports).toEqual([]);
  });
});
