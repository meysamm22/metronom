import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Report } from './report';
import type { BeatInfo } from './types';

const env = vi.hoisted(() => ({
  native: true,
  calls: [] as { method: string; options?: unknown }[],
  fail: false,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => env.native, getPlatform: () => (env.native ? 'ios' : 'web') },
  registerPlugin: () => ({
    capabilities: () => Promise.resolve({ vibrate: true, flash: true }),
    signal: (options: unknown) => {
      env.calls.push({ method: 'signal', options });
      return env.fail ? Promise.reject(new Error('torch busy')) : Promise.resolve();
    },
    release: () => {
      env.calls.push({ method: 'release' });
      return Promise.resolve();
    },
  }),
}));

async function load() {
  vi.resetModules();
  const signals = await import('./stageSignals');
  const reports: Report[] = [];
  (await import('./report')).setReporter((r) => reports.push(r));
  return { ...signals, reports };
}

const beat = (over: Partial<BeatInfo>): BeatInfo => ({
  sectionIndex: 0,
  countIn: false,
  bpm: 120,
  timeSignature: '4/4',
  sectionName: 'Verse',
  bar: 2,
  totalBars: 4,
  beat: 1,
  totalBeats: 4,
  isAccent: true,
  ...over,
});

beforeEach(() => {
  env.native = true;
  env.calls = [];
  env.fail = false;
});

describe('signalling a beat', () => {
  it('sends the phone only what is on', async () => {
    const { signalBeat } = await load();
    signalBeat(beat({}), 'bars', 'off');
    signalBeat(beat({}), 'off', 'beats');
    signalBeat(beat({ beat: 2 }), 'bars', 'off'); // not signalled at "each bar"
    signalBeat(beat({}), 'off', 'off');
    expect(env.calls).toEqual([
      { method: 'signal', options: { vibrateMs: 60, intensity: 1 } },
      { method: 'signal', options: { flashMs: 90 } },
    ]);
  });

  it('sends a long one where a section starts', async () => {
    const { signalBeat } = await load();
    signalBeat(beat({ bar: 1 }), 'beats', 'beats');
    expect(env.calls[0].options).toEqual({ vibrateMs: 220, intensity: 1, flashMs: 330 });
  });

  it('reports a failing phone once, not on every beat, until playing stops', async () => {
    env.fail = true;
    const { signalBeat, releaseSignals, reports } = await load();
    for (let i = 0; i < 5; i++) signalBeat(beat({}), 'beats', 'off');
    await Promise.resolve();
    await Promise.resolve();
    expect(reports.map((r) => r.where)).toEqual(['signals.beat']);

    releaseSignals();
    signalBeat(beat({}), 'beats', 'off');
    await Promise.resolve();
    await Promise.resolve();
    expect(reports).toHaveLength(2);
  });

  it('turns the flash off when playing stops', async () => {
    const { releaseSignals } = await load();
    releaseSignals();
    expect(env.calls).toEqual([{ method: 'release' }]);
  });

  it('in a browser, vibrates if it can and has no flash', async () => {
    env.native = false;
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate });
    const { signalBeat, signalCapabilities } = await load();
    expect(await signalCapabilities()).toEqual({ vibrate: true, flash: false });
    signalBeat(beat({}), 'bars', 'bars');
    expect(vibrate).toHaveBeenCalledWith(60);
    expect(env.calls).toEqual([]);
    vi.unstubAllGlobals();
  });
});
