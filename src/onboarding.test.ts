import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  markTourDone,
  markWelcomeSeen,
  skipForExistingUser,
  tourPending,
  welcomePending,
} from './onboarding';
import { clearLocalData } from './store';
import { resetReportLimits, setReporter, type Report } from './report';

vi.mock('./supabase', () => ({ isSupabaseConfigured: false, supabase: {} }));

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  resetReportLimits();
  setReporter(null);
  vi.unstubAllGlobals();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('introduction for new users', () => {
  it('a new user gets the welcome pages, then the tour, each only once', () => {
    skipForExistingUser(false);
    expect([welcomePending(), tourPending()]).toEqual([true, true]);

    markWelcomeSeen();
    // The user is "using the app" from here on, but the tour still has to run,
    // even if the app was closed before it.
    skipForExistingUser(true);
    expect([welcomePending(), tourPending()]).toEqual([false, true]);

    markTourDone();
    expect([welcomePending(), tourPending()]).toEqual([false, false]);
  });

  it('someone who already used the app before this update sees neither', () => {
    skipForExistingUser(true);
    expect([welcomePending(), tourPending()]).toEqual([false, false]);
  });

  it('neither comes back after logging out', () => {
    markWelcomeSeen();
    markTourDone();
    clearLocalData();
    skipForExistingUser(false);
    expect([welcomePending(), tourPending()]).toEqual([false, false]);
  });

  it('if storage is broken, it is skipped (not shown on every launch) and reported', () => {
    const reports: Report[] = [];
    setReporter((r) => reports.push(r));
    const broken = () => {
      throw new Error('storage unavailable');
    };
    vi.stubGlobal('localStorage', { getItem: broken, setItem: broken });

    expect([welcomePending(), tourPending()]).toEqual([false, false]);
    expect(() => markTourDone()).not.toThrow();
    expect(reports.map((r) => r.where)).toContain('onboarding.read');
    expect(reports.map((r) => r.where)).toContain('onboarding.write');
  });
});
