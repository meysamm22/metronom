import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from './audioEngine';
import type { Report } from './report';
import {
  getAccentBeats,
  getBeatsPerBar,
  type BeatInfo,
  type Song,
  type TimeSignature,
} from './types';

/*
 * The engine runs against a fake AudioContext whose clock is the fake timer
 * clock, so "audio time" and "JS timer time" advance together and every
 * scheduled start time can be checked exactly.
 */

const env = vi.hoisted(() => ({
  platform: 'ios',
  baseLatency: 0,
  outputLatency: 0,
  /** Cue words whose recording "failed to load". */
  missingCues: new Set<string>(),
  /** While set, loading the cue recordings waits on it. */
  preload: null as Promise<void> | null,
  contextsCreated: 0,
  /** What resume() returns; null resolves at once. */
  resume: null as Promise<void> | null,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => env.platform,
    isNativePlatform: () => env.platform !== 'web',
  },
}));
vi.mock('@capacitor-community/keep-awake', () => ({
  KeepAwake: {
    keepAwake: () => Promise.resolve(),
    allowSleep: () => Promise.resolve(),
  },
}));
vi.mock('./cueAudio', async (actual) => ({
  ...(await actual<typeof import('./cueAudio')>()),
  preloadAllCueBuffers: () => env.preload ?? Promise.resolve(),
  getCueBuffer: (word: string) =>
    env.missingCues.has(word) ? null : { kind: 'cue', word },
}));

type Sound = { kind: 'accent' | 'click' | 'cue'; word?: string };
interface Played extends Sound {
  /** When the sound is due on the audio clock. */
  time: number;
  /** Audio clock when it was handed to Web Audio. */
  scheduledAt: number;
}

let played: Played[] = [];
let ctx: FakeAudioContext;

class FakeAudioContext {
  sampleRate = 48000;
  baseLatency = env.baseLatency;
  outputLatency = env.outputLatency;
  destination = {};
  private t0 = Date.now();
  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    ctx = this;
    env.contextsCreated++;
  }
  state = 'running';
  /** When set, the clock stands still at this time. */
  frozenAt: number | null = null;
  private listeners = new Set<() => void>();
  addEventListener(_type: string, fn: () => void) {
    this.listeners.add(fn);
  }
  removeEventListener(_type: string, fn: () => void) {
    this.listeners.delete(fn);
  }
  setState(state: string) {
    this.state = state;
    this.listeners.forEach((fn) => fn());
  }
  get currentTime() {
    return this.frozenAt ?? (Date.now() - this.t0) / 1000;
  }
  resume() {
    return env.resume ?? Promise.resolve();
  }
  /** Every gain node made, in order: the first of a run is the engine's output. */
  gains: { gain: { value: number } }[] = [];
  createGain() {
    const node = { gain: { value: 1 }, connect() {} };
    this.gains.push(node);
    return node;
  }
  createBufferSource() {
    const src = {
      buffer: null as Sound | null,
      connect() {},
      start: (time: number) =>
        played.push({ ...src.buffer!, time, scheduledAt: this.currentTime }),
    };
    return src;
  }
}

/** Renders the click buffers; tags them by pitch so tests can tell them apart. */
class FakeOfflineAudioContext {
  destination = {};
  private osc = { frequency: { value: 0 }, type: '', connect() {}, start() {}, stop() {} };
  createOscillator() {
    return this.osc;
  }
  createGain() {
    return {
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {},
    };
  }
  startRendering(): Promise<Sound> {
    return Promise.resolve({
      kind: this.osc.frequency.value === 1000 ? 'accent' : 'click',
    });
  }
}

/** Imports a fresh engine (the platform is read once, at import). */
async function loadEngine(platform: 'ios' | 'android') {
  env.platform = platform;
  vi.resetModules();
  return (await import('./audioEngine')).AudioEngine;
}

/** The report module instance the freshly loaded engine uses. */
async function captureReports() {
  const reports: Report[] = [];
  (await import('./report')).setReporter((r) => reports.push(r));
  return reports;
}

function makeSong(
  timeSignature: TimeSignature,
  bpm: number,
  sections: Song['sections']
): Song {
  return { id: 'song', name: 'Test', bpm, timeSignature, sections };
}

async function play(Engine: typeof AudioEngine, song: Song) {
  const engine = new Engine();
  const beats: { info: BeatInfo; heardAt: number }[] = [];
  const finishes: number[] = [];
  engine.setCallbacks(
    (info) => beats.push({ info, heardAt: ctx.currentTime }),
    () => finishes.push(ctx.currentTime)
  );
  await engine.start(song);
  return { engine, beats, finishes };
}

const totalBeats = (song: Song) =>
  song.sections.reduce((n, s) => n + s.bars, 0) *
  getBeatsPerBar(song.timeSignature);

const songSeconds = (song: Song) => (totalBeats(song) * 60) / song.bpm;

const clicks = () => played.filter((p) => p.kind !== 'cue');

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('OfflineAudioContext', FakeOfflineAudioContext);
  played = [];
  env.baseLatency = 0;
  env.outputLatency = 0;
  env.missingCues = new Set();
  env.preload = null;
  env.contextsCreated = 0;
  env.resume = null;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('click timing', () => {
  it.each<[TimeSignature, number]>([
    ['4/4', 40],
    ['4/4', 120],
    ['4/4', 300],
    ['3/4', 97],
    ['7/8', 220],
    ['12/8', 180],
  ])('%s at %i BPM: every click exactly 60/BPM apart, no drift', async (ts, bpm) => {
    const AudioEngine = await loadEngine('ios');
    const song = makeSong(ts, bpm, [
      { name: 'A', bars: 3 },
      { name: 'B', bars: 2 },
    ]);
    await play(AudioEngine, song);
    vi.advanceTimersByTime(songSeconds(song) * 1000 + 1000);

    const times = clicks().map((c) => c.time);
    expect(times).toHaveLength(totalBeats(song));
    const spb = 60 / bpm;
    expect(times[0]).toBeCloseTo(0.05, 9);
    times.forEach((t, i) => expect(t).toBeCloseTo(0.05 + i * spb, 9));
  });

  it('stays exact over a long song (200 bars at 137 BPM)', async () => {
    const AudioEngine = await loadEngine('ios');
    const song = makeSong('4/4', 137, [{ name: 'A', bars: 200 }]);
    await play(AudioEngine, song);
    vi.advanceTimersByTime(songSeconds(song) * 1000 + 1000);

    const times = clicks().map((c) => c.time);
    expect(times).toHaveLength(800);
    // Accumulated float error after 800 beats stays far below a sample.
    expect(Math.abs(times[799] - (0.05 + (799 * 60) / 137))).toBeLessThan(1e-9);
  });

  it('never schedules a click late when the main thread stalls 60 ms', async () => {
    const AudioEngine = await loadEngine('ios');
    const song = makeSong('4/4', 200, [{ name: 'A', bars: 8 }]);
    await play(AudioEngine, song);

    // Freeze JS (timers don't run) while the audio clock keeps going.
    for (let i = 0; i < 40; i++) {
      vi.setSystemTime(Date.now() + 60);
      vi.advanceTimersByTime(40);
    }
    vi.advanceTimersByTime(songSeconds(song) * 1000);

    const all = clicks();
    expect(all).toHaveLength(totalBeats(song));
    for (const c of all) expect(c.time).toBeGreaterThanOrEqual(c.scheduledAt);
    all.forEach((c, i) => expect(c.time).toBeCloseTo(0.05 + i * 0.3, 9));
  });

  it.each(['2/4', '4/4', '5/4', '6/8', '7/8', '9/8', '12/8'] as TimeSignature[])(
    '%s accents land on the meter’s group starts',
    async (ts) => {
      const AudioEngine = await loadEngine('ios');
      const song = makeSong(ts, 120, [{ name: 'A', bars: 2 }]);
      await play(AudioEngine, song);
      vi.advanceTimersByTime(songSeconds(song) * 1000 + 1000);

      const beats = getBeatsPerBar(ts);
      const accents = getAccentBeats(ts);
      clicks().forEach((c, i) =>
        expect(c.kind).toBe(accents.includes(i % beats) ? 'accent' : 'click')
      );
    }
  );
});

describe('cues', () => {
  it('speaks each cue word on its beat of the cue bar, in time with the click', async () => {
    const AudioEngine = await loadEngine('ios');
    const song = makeSong('4/4', 120, [
      { name: 'Verse', bars: 4, cue: { bar: 3, words: ['chorus', '-', '3', '4'] } },
      { name: 'Chorus', bars: 2 },
    ]);
    await play(AudioEngine, song);
    vi.advanceTimersByTime(songSeconds(song) * 1000 + 1000);

    const cues = played.filter((p) => p.kind === 'cue');
    const click = (bar: number, beat: number) =>
      clicks()[(bar - 1) * 4 + (beat - 1)].time;
    // '-' is a silent beat: click only.
    expect(cues.map((c) => c.word)).toEqual(['chorus', '3', '4']);
    expect(cues[0].time).toBe(click(3, 1));
    expect(cues[1].time).toBe(click(3, 3));
    expect(cues[2].time).toBe(click(3, 4));
  });

  it('reports position and cue word for every beat', async () => {
    const AudioEngine = await loadEngine('ios');
    const song = makeSong('3/4', 180, [
      { name: 'Intro', bars: 1 },
      { name: 'Verse', bars: 2, cue: { bar: 2, words: ['verse', '-', '3'] } },
    ]);
    const { beats } = await play(AudioEngine, song);
    vi.advanceTimersByTime(songSeconds(song) * 1000 + 1000);

    expect(
      beats.map(({ info }) =>
        [info.sectionName, info.bar, info.beat, info.isAccent, info.cueWord ?? ''].join(' ')
      )
    ).toEqual([
      'Intro 1 1 true ',
      'Intro 1 2 false ',
      'Intro 1 3 false ',
      'Verse 1 1 true ',
      'Verse 1 2 false ',
      'Verse 1 3 false ',
      'Verse 2 1 true verse',
      'Verse 2 2 false ',
      'Verse 2 3 false 3',
    ]);
    expect(beats.every(({ info }) => info.totalBeats === 3)).toBe(true);
  });
});

describe('UI sync (beat lights)', () => {
  beforeEach(() => {
    env.baseLatency = 0.012;
    env.outputLatency = 0.085;
  });

  it('iOS: lights fire exactly when each click is due', async () => {
    const AudioEngine = await loadEngine('ios');
    const song = makeSong('4/4', 150, [{ name: 'A', bars: 4 }]);
    const { beats } = await play(AudioEngine, song);
    vi.advanceTimersByTime(songSeconds(song) * 1000 + 1000);

    const times = clicks().map((c) => c.time);
    expect(beats).toHaveLength(times.length);
    beats.forEach((b, i) => expect(Math.abs(b.heardAt - times[i])).toBeLessThan(0.0015));
  });

  it('Android: lights wait for the output latency so they match the sound', async () => {
    const AudioEngine = await loadEngine('android');
    const song = makeSong('4/4', 150, [{ name: 'A', bars: 4 }]);
    const { beats } = await play(AudioEngine, song);
    vi.advanceTimersByTime(songSeconds(song) * 1000 + 1000);

    const times = clicks().map((c) => c.time);
    expect(beats).toHaveLength(times.length);
    // Sound timing itself is untouched; only the lights are delayed.
    times.forEach((t, i) => expect(t).toBeCloseTo(0.05 + i * 0.4, 9));
    beats.forEach((b, i) =>
      expect(Math.abs(b.heardAt - (times[i] + 0.097))).toBeLessThan(0.0015)
    );
  });

  it('Android: ignores a nonsense latency reading', async () => {
    env.outputLatency = Number.POSITIVE_INFINITY;
    const AudioEngine = await loadEngine('android');
    const song = makeSong('4/4', 120, [{ name: 'A', bars: 1 }]);
    const { beats } = await play(AudioEngine, song);
    vi.advanceTimersByTime(3000);

    const times = clicks().map((c) => c.time);
    beats.forEach((b, i) => expect(Math.abs(b.heardAt - times[i])).toBeLessThan(0.0015));
  });
});

describe('start, stop and finish', () => {
  it.each(['ios', 'android'] as const)(
    '%s: finishes once, after the last beat is shown',
    async (platform) => {
      env.outputLatency = 0.2;
      const AudioEngine = await loadEngine(platform);
      const song = makeSong('4/4', 120, [{ name: 'A', bars: 2 }]);
      const { engine, beats, finishes } = await play(AudioEngine, song);
      vi.advanceTimersByTime(songSeconds(song) * 1000 + 2000);

      expect(beats).toHaveLength(8);
      expect(finishes).toHaveLength(1);
      expect(finishes[0]).toBeGreaterThanOrEqual(beats[7].heardAt);
      expect(engine.isPlaying).toBe(false);
    }
  );

  it('stop() silences everything, including lights already queued', async () => {
    const AudioEngine = await loadEngine('android');
    const song = makeSong('4/4', 120, [{ name: 'A', bars: 16 }]);
    const { engine, beats, finishes } = await play(AudioEngine, song);
    vi.advanceTimersByTime(1000);
    engine.stop();
    const playedAtStop = played.length;
    const beatsAtStop = beats.length;

    vi.advanceTimersByTime(songSeconds(song) * 1000);
    expect(engine.isPlaying).toBe(false);
    expect(played).toHaveLength(playedAtStop);
    expect(beats).toHaveLength(beatsAtStop);
    expect(finishes).toHaveLength(0);
  });

  it('restarting drops callbacks from the previous run', async () => {
    const AudioEngine = await loadEngine('android');
    env.outputLatency = 0.25;
    const engine = new AudioEngine();
    const names: string[] = [];
    engine.setCallbacks(
      (info) => names.push(info.sectionName),
      () => {}
    );
    await engine.start(makeSong('4/4', 240, [{ name: 'Old', bars: 8 }]));
    vi.advanceTimersByTime(500);
    const oldCount = names.length;

    await engine.start(makeSong('4/4', 240, [{ name: 'New', bars: 1 }]));
    vi.advanceTimersByTime(3000);
    expect(names.slice(oldCount).every((n) => n === 'New')).toBe(true);
    expect(names.filter((n) => n === 'New')).toHaveLength(4);
  });

  it('plays an unknown time signature as 4/4 instead of crashing', async () => {
    const AudioEngine = await loadEngine('ios');
    const song = makeSong('11/16' as TimeSignature, 120, [{ name: 'A', bars: 2 }]);
    const { beats } = await play(AudioEngine, song);
    vi.advanceTimersByTime(6000);
    expect(beats).toHaveLength(8);
  });
});

describe('safety nets', () => {
  it('all players share one AudioContext (iOS allows only a few)', async () => {
    const AudioEngine = await loadEngine('ios');
    const song = makeSong('4/4', 120, [{ name: 'A', bars: 1 }]);
    for (let i = 0; i < 10; i++) {
      const { engine } = await play(AudioEngine, song);
      engine.stop();
    }
    expect(env.contextsCreated).toBe(1);
  });

  it('Stop tapped while the sounds are still loading really stops', async () => {
    const AudioEngine = await loadEngine('ios');
    let release!: () => void;
    env.preload = new Promise<void>((r) => (release = r));
    const engine = new AudioEngine();
    const starting = engine.start(makeSong('4/4', 120, [{ name: 'A', bars: 4 }]));
    await Promise.resolve();
    engine.stop();
    release();
    expect(await starting).toEqual([]);

    vi.advanceTimersByTime(10_000);
    expect(played).toHaveLength(0);
    expect(engine.isPlaying).toBe(false);
  });

  it('reports which of the song’s cues have no recording, and still plays', async () => {
    env.missingCues = new Set(['chorus', '3']);
    const AudioEngine = await loadEngine('ios');
    const engine = new AudioEngine();
    const missing = await engine.start(
      makeSong('4/4', 120, [
        { name: 'A', bars: 2, cue: { bar: 2, words: ['chorus', '-', '3', '4'] } },
      ])
    );
    expect(missing.sort()).toEqual(['3', 'chorus']);

    vi.advanceTimersByTime(6000);
    expect(clicks()).toHaveLength(8);
    expect(played.filter((p) => p.kind === 'cue').map((p) => p.word)).toEqual(['4']);
  });

  it('a normal run reports nothing', async () => {
    const AudioEngine = await loadEngine('android');
    const reports = await captureReports();
    const song = makeSong('7/8', 200, [{ name: 'A', bars: 8 }]);
    await play(AudioEngine, song);
    vi.advanceTimersByTime(songSeconds(song) * 1000 + 1000);
    expect(reports).toEqual([]);
  });

  it('reports late clicks once per run, with how late and no song data', async () => {
    const AudioEngine = await loadEngine('android');
    const reports = await captureReports();
    const song = makeSong('4/4', 300, [{ name: 'Secret Song Section', bars: 8 }]);
    await play(AudioEngine, song);
    vi.advanceTimersByTime(1000);
    // A 500 ms stall: longer than the look-ahead can cover.
    vi.setSystemTime(Date.now() + 500);
    vi.advanceTimersByTime(songSeconds(song) * 1000);

    expect(reports).toHaveLength(1);
    const [r] = reports;
    expect(r.where).toBe('audio.late');
    expect(r.extra).toMatchObject({ bpm: 300, timeSignature: '4/4', platform: 'android' });
    expect(Number(r.extra?.count)).toBeGreaterThan(0);
    expect(Number(r.extra?.maxLateMs)).toBeGreaterThan(150);
    expect(JSON.stringify(r.extra)).not.toContain('Secret');
  });
});

describe('audio taken away by the system', () => {
  const song = makeSong('4/4', 120, [{ name: 'Secret Song Section', bars: 30 }]);

  async function playWatched() {
    const AudioEngine = await loadEngine('ios');
    const reports = await captureReports();
    const engine = new AudioEngine();
    const interrupted = vi.fn();
    engine.setCallbacks(() => {}, () => {}, interrupted);
    await engine.start(song);
    vi.advanceTimersByTime(1000);
    return { engine, reports, interrupted };
  }

  it.each(['interrupted', 'suspended'])(
    'a phone call (%s) stops the song, tells the player and reports it once',
    async (state) => {
      const { engine, reports, interrupted } = await playWatched();
      const before = played.length;
      ctx.setState(state);
      // The system gives the audio back: the click must not return by itself.
      ctx.setState('running');
      vi.advanceTimersByTime(5000);

      expect(engine.isPlaying).toBe(false);
      expect(interrupted).toHaveBeenCalledTimes(1);
      expect(played).toHaveLength(before);
      expect(reports.map((r) => [r.where, r.extra?.reason])).toEqual([
        ['audio.interrupted', state],
      ]);
      expect(JSON.stringify(reports[0].extra)).not.toContain('Secret');
    }
  );

  it('a clock that stops while the state still says "running" counts too', async () => {
    const { engine, reports, interrupted } = await playWatched();
    ctx.frozenAt = ctx.currentTime;
    vi.advanceTimersByTime(1500);
    expect(engine.isPlaying).toBe(true); // a short hiccup is tolerated
    vi.advanceTimersByTime(1000);

    expect(engine.isPlaying).toBe(false);
    expect(interrupted).toHaveBeenCalledTimes(1);
    expect(reports.map((r) => r.extra?.reason)).toEqual(['clock-stopped']);
  });

  it('a state change after Stop is not an interruption', async () => {
    const { engine, reports, interrupted } = await playWatched();
    engine.stop();
    ctx.setState('suspended');
    expect(interrupted).not.toHaveBeenCalled();
    expect(reports).toEqual([]);
  });

  it('start() fails instead of waiting forever when the audio stays blocked', async () => {
    env.resume = new Promise(() => {});
    const AudioEngine = await loadEngine('ios');
    const failed = expect(new AudioEngine().start(song)).rejects.toThrow('did not start in time');
    await vi.advanceTimersByTimeAsync(5000);
    await failed;
    expect(played).toHaveLength(0);
  });

  it('start() fails when the audio is lost while loading', async () => {
    const AudioEngine = await loadEngine('ios');
    const engine = new AudioEngine();
    let release!: () => void;
    env.preload = new Promise<void>((r) => (release = r));
    const failed = expect(engine.start(song)).rejects.toThrow('not running (interrupted)');
    ctx.setState('interrupted');
    release();
    await failed;
    expect(engine.isPlaying).toBe(false);
  });
});

describe('starting mid-song and changing tempo or meter', () => {
  const song: Song = {
    id: 's',
    name: 'Test',
    bpm: 120,
    timeSignature: '4/4',
    sections: [
      { name: 'Verse', bars: 2, cue: { bar: 2, words: ['chorus', '2', '3', '4'] } },
      { name: 'Chorus', bars: 2, timeSignature: '3/4', bpm: 90 },
      { name: 'Odd', bars: 1, timeSignature: '7/8' },
    ],
  };

  it('each beat lasts as long as its own section’s beats', async () => {
    const AudioEngine = await loadEngine('ios');
    await play(AudioEngine, song);
    vi.advanceTimersByTime(20_000);

    const times = clicks().map((c) => c.time);
    // 8 beats at 120, then 6 at 90, then 7 eighths at 240 (same pulse as 120).
    expect(times).toHaveLength(8 + 6 + 7);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    gaps.slice(0, 8).forEach((g) => expect(g).toBeCloseTo(0.5, 9));
    gaps.slice(8, 14).forEach((g) => expect(g).toBeCloseTo(60 / 90, 9));
    gaps.slice(14).forEach((g) => expect(g).toBeCloseTo(0.25, 9));
  });

  it('accents follow each section’s own meter', async () => {
    const AudioEngine = await loadEngine('ios');
    await play(AudioEngine, song);
    vi.advanceTimersByTime(20_000);

    const kinds = clicks().map((c) => (c.kind === 'accent' ? 'A' : '.')).join('');
    expect(kinds).toBe('A...A...' + 'A..A..' + 'A.A.A..');
  });

  it('starts at the chosen section, with a count-in in its tempo and meter', async () => {
    const AudioEngine = await loadEngine('ios');
    const engine = new AudioEngine();
    const beats: BeatInfo[] = [];
    engine.setCallbacks((b) => beats.push(b), () => {});
    await engine.start(song, { from: 1, countIn: true });
    vi.advanceTimersByTime(20_000);

    expect(
      beats.map((b) => `${b.countIn ? 'in' : b.sectionName}:${b.bar}.${b.beat}${b.cueWord ? `:${b.cueWord}` : ''}`)
    ).toEqual([
      // The verse's cue doesn't fit the 3/4 bar, so the count-in names the chorus.
      'in:1.1:chorus', 'in:1.2:2', 'in:1.3:3',
      'Chorus:1.1', 'Chorus:1.2', 'Chorus:1.3', 'Chorus:2.1', 'Chorus:2.2', 'Chorus:2.3',
      'Odd:1.1', 'Odd:1.2', 'Odd:1.3', 'Odd:1.4', 'Odd:1.5', 'Odd:1.6', 'Odd:1.7',
    ]);
    expect(beats.slice(0, 3).every((b) => b.sectionIndex === 1 && b.bpm === 90)).toBe(true);
    const times = clicks().map((c) => c.time);
    expect(times[0]).toBeCloseTo(0.05, 9);
    expect(times[3] - times[2]).toBeCloseTo(60 / 90, 9);
  });

  it('without a count-in, the first click is the section’s first beat', async () => {
    const AudioEngine = await loadEngine('ios');
    const engine = new AudioEngine();
    const beats: BeatInfo[] = [];
    engine.setCallbacks((b) => beats.push(b), () => {});
    await engine.start(song, { from: 2 });
    vi.advanceTimersByTime(5000);
    expect(beats[0]).toMatchObject({ sectionName: 'Odd', bar: 1, beat: 1, countIn: false, bpm: 240 });
    expect(beats).toHaveLength(7);
  });
});

describe('silent (Visual mode)', () => {
  const song = makeSong('4/4', 120, [{ name: 'A', bars: 2 }]);

  it('keeps every click in time, through an output turned down to nothing', async () => {
    const AudioEngine = await loadEngine('ios');
    const engine = new AudioEngine();
    const beats: BeatInfo[] = [];
    engine.setCallbacks((b) => beats.push(b), () => {});
    await engine.start(song, { muted: true });
    const out = ctx.gains[0];
    expect(out.gain.value).toBe(0);
    await vi.advanceTimersByTimeAsync(songSeconds(song) * 1000 + 500);
    // Still scheduled on the audio clock, so the beats on screen stay exact.
    expect(clicks()).toHaveLength(8);
    clicks().forEach((c, i) => expect(c.time - clicks()[0].time).toBeCloseTo(i * 0.5, 9));
    expect(beats).toHaveLength(8);
  });

  it('can be switched mid-song, and stays as set for the next start', async () => {
    const AudioEngine = await loadEngine('ios');
    const engine = new AudioEngine();
    engine.setCallbacks(() => {}, () => {});
    await engine.start(song);
    const first = ctx.gains[0];
    expect(first.gain.value).toBe(1);
    engine.setMuted(true);
    expect(first.gain.value).toBe(0);

    engine.stop();
    const made = ctx.gains.length;
    await engine.start(song);
    expect(ctx.gains[made].gain.value).toBe(0);
    engine.setMuted(false);
    expect(ctx.gains[made].gain.value).toBe(1);
    engine.stop();
  });
});
