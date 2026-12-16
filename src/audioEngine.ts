import { Capacitor } from '@capacitor/core';
import { KeepAwake } from '@capacitor-community/keep-awake';
import type { Song, BeatInfo } from './types';
import { getBeatsPerBar, getAccentBeats, SILENT_CUE } from './types';
import { preloadAllCueBuffers, getCueBuffer } from './cueAudio';
import { playPlan, type PlayStep } from './playback';
import { reportError, reportWarning, toError } from './report';

/**
 * Safari 17+ / iOS WKWebView expose navigator.audioSession. Setting it to
 * 'playback' makes Web Audio ignore the ring/silent switch and keeps the
 * session alive with the screen locked.
 */
function requestPlaybackAudioSession(): void {
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (nav.audioSession) {
    try {
      nav.audioSession.type = 'playback';
    } catch (e) {
      // Older WebKit: property exists but is read-only. Native AVAudioSession
      // config in the iOS app covers this case.
      reportWarning(toError(e).message, 'audio.session-type');
    }
  }
}

/**
 * Android's audio path adds a large, device-dependent delay between scheduling
 * a sound and hearing it (~30-150 ms on phones, far more on Bluetooth or the
 * emulator). iOS is ~5-10 ms, so it is left uncompensated.
 */
const COMPENSATE_OUTPUT_LATENCY = Capacitor.getPlatform() === 'android';

/**
 * One AudioContext for the whole app. iOS allows only a few at a time, and
 * the player screen is opened again for every song.
 */
let sharedCtx: AudioContext | null = null;
let clickAccentBuf: AudioBuffer | null = null;
let clickNormalBuf: AudioBuffer | null = null;

function audioContext(): AudioContext {
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioContext();
    clickAccentBuf = clickNormalBuf = null;
  }
  return sharedCtx;
}

const RESUME_TIMEOUT_MS = 5000;

/**
 * resume() can stay pending forever while another app (e.g. a phone call)
 * owns the audio, so give up after a while instead of silently waiting.
 */
async function resumeContext(ctx: AudioContext): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Audio did not start in time (${ctx.state})`)),
      RESUME_TIMEOUT_MS
    );
  });
  try {
    await Promise.race([ctx.resume(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function allowSleep(): void {
  KeepAwake.allowSleep().catch((e) => {
    if (Capacitor.isNativePlatform()) reportError(e, 'audio.allow-sleep');
  });
}

/** Cue words that will play but whose recording failed to load. */
function missingCueWords(plan: PlayStep[]): string[] {
  const words = new Set(plan.flatMap((step) => step.section.cue?.words ?? []));
  return [...words].filter((w) => w !== SILENT_CUE && !getCueBuffer(w));
}

export interface StartOptions {
  /** Index of the section to start at. */
  from?: number;
  /** Play one bar of count-in first (used when starting mid-song). */
  countIn?: boolean;
  /** Keep time without a sound (Visual mode on stage). See setMuted(). */
  muted?: boolean;
}

export type BeatCallback = (info: BeatInfo) => void;
export type FinishCallback = () => void;
export type InterruptedCallback = () => void;

/**
 * High-precision metronome engine using Web Audio API look-ahead scheduling.
 *
 * ALL audio — clicks and voice cues — is played via AudioBufferSourceNode.start(time)
 * for sample-accurate timing on the hardware audio clock.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private nextBeatTime = 0;
  /** What this run plays, and where it is in it. */
  private plan: PlayStep[] = [];
  private stepIdx = 0;
  private barInSection = 0;
  private beatInBar = 0;
  private timerID: number | null = null;
  private _isPlaying = false;
  /** Bumped on stop so UI callbacks from an earlier run are dropped. */
  private runId = 0;
  private song: Song | null = null;
  private onBeat: BeatCallback | null = null;
  private onFinish: FinishCallback | null = null;
  private onInterrupted: InterruptedCallback | null = null;
  /** Every click and cue of this run goes through here, so it can be muted live. */
  private out: GainNode | null = null;
  private muted = false;

  /** Clicks this run that were handed to the audio clock after their time. */
  private lateCount = 0;
  private maxLateMs = 0;

  /** For spotting an audio clock that has stopped without any error. */
  private lastClock = -1;
  private frozenTicks = 0;

  private readonly SCHEDULE_AHEAD = 0.1;
  private readonly LOOKAHEAD_MS = 25;
  /** ~2 s of scheduler ticks; longer than a slow Bluetooth start. */
  private readonly FROZEN_TICKS = 80;

  get isPlaying() {
    return this._isPlaying;
  }

  /**
   * Silent or not, straight away. Muting keeps the audio clock running, so
   * the beat (and Visual mode) stays exactly in time.
   */
  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.out) this.out.gain.value = muted ? 0 : 1;
  }

  setCallbacks(
    onBeat: BeatCallback,
    onFinish: FinishCallback,
    onInterrupted?: InterruptedCallback
  ) {
    this.onBeat = onBeat;
    this.onFinish = onFinish;
    this.onInterrupted = onInterrupted ?? null;
  }

  /** The section playing now, or null. */
  private get step(): PlayStep | null {
    return this.plan[this.stepIdx] ?? null;
  }

  /**
   * Starts the song, from its first section unless `from` says otherwise.
   * Resolves with the cue words whose recording could not be loaded (the
   * click still plays; those cues are silent). Throws if the audio system
   * can't be started.
   */
  async start(song: Song, options: StartOptions = {}): Promise<string[]> {
    this.stop();
    const run = this.runId;
    this.song = song;
    const plan = playPlan(song, options.from, options.countIn);

    requestPlaybackAudioSession();
    // Never let the screen sleep mid-song: on iOS a locked screen suspends JS
    // timers, which would silently stop the look-ahead scheduler.
    KeepAwake.keepAwake().catch((e) => {
      if (Capacitor.isNativePlatform()) reportError(e, 'audio.keep-awake');
    });

    this.ctx = audioContext();
    await resumeContext(this.ctx);

    if (!clickAccentBuf) clickAccentBuf = await this.renderClick(1000, 0.7);
    if (!clickNormalBuf) clickNormalBuf = await this.renderClick(800, 0.35);

    await preloadAllCueBuffers(this.ctx);

    // Stopped (or restarted) while loading: don't start this run.
    if (run !== this.runId) return [];
    // Interrupted again while loading: playing now would be silent.
    if (this.ctx.state !== 'running') {
      throw new Error(`Audio is not running (${this.ctx.state})`);
    }

    // Each failed load is already reported by cueAudio (and retried on the
    // next start); here the player just needs to know which cues are silent.
    const missing = missingCueWords(plan);

    this.lateCount = 0;
    this.maxLateMs = 0;
    this.lastClock = -1;
    this.frozenTicks = 0;
    this.ctx.addEventListener('statechange', this.handleStateChange);
    if (options.muted !== undefined) this.muted = options.muted;
    this.out = this.ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 1;
    this.out.connect(this.ctx.destination);
    this.plan = plan;
    this.stepIdx = 0;
    this.barInSection = 0;
    this.beatInBar = 0;
    this._isPlaying = true;
    this.nextBeatTime = this.ctx.currentTime + 0.05;

    this.scheduler();
    this.timerID = window.setInterval(() => this.scheduler(), this.LOOKAHEAD_MS);
    return missing;
  }

  stop() {
    this.reportLateClicks();
    this.ctx?.removeEventListener('statechange', this.handleStateChange);
    this._isPlaying = false;
    this.runId++;
    if (this.timerID !== null) {
      window.clearInterval(this.timerID);
      this.timerID = null;
    }
    // Clicks already scheduled play out through it, then it is dropped.
    this.out = null;
    allowSleep();
  }

  private handleStateChange = () => {
    if (this._isPlaying && this.ctx && this.ctx.state !== 'running') {
      this.interrupt(this.ctx.state);
    }
  };

  /**
   * The system took the audio away mid-song (phone call, Siri...). No error
   * is thrown: the audio clock just stops. Stop the song rather than let the
   * click come back later, out of time with the band.
   */
  private interrupt(reason: string) {
    const step = this.step;
    this.stop();
    reportWarning('Audio interrupted while playing', 'audio.interrupted', {
      reason,
      bpm: step ? Math.round(step.bpm) : undefined,
      timeSignature: step?.timeSignature,
      platform: Capacitor.getPlatform(),
    });
    this.onInterrupted?.();
  }

  /** True when the clock has stood still although the state says "running". */
  private clockStopped(): boolean {
    const now = this.ctx!.currentTime;
    this.frozenTicks = now === this.lastClock ? this.frozenTicks + 1 : 0;
    this.lastClock = now;
    return this.frozenTicks >= this.FROZEN_TICKS;
  }

  /**
   * A late click is the one failure musicians hear. The look-ahead makes it
   * rare (JS would have to stall >75 ms), so any occurrence is worth knowing.
   */
  private reportLateClicks() {
    // At the end of the song it has already moved past the last section.
    const step = this.step ?? this.plan[this.plan.length - 1];
    if (this.lateCount > 0 && step) {
      reportWarning('Clicks played late', 'audio.late', {
        count: this.lateCount,
        maxLateMs: Math.round(this.maxLateMs),
        bpm: Math.round(step.bpm),
        timeSignature: step.timeSignature,
        platform: Capacitor.getPlatform(),
      });
    }
    this.lateCount = 0;
    this.maxLateMs = 0;
  }

  private async renderClick(freq: number, vol: number): Promise<AudioBuffer> {
    const sr = this.ctx!.sampleRate;
    const dur = 0.06;
    const offline = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);
    const osc = offline.createOscillator();
    const gain = offline.createGain();
    osc.connect(gain);
    gain.connect(offline.destination);
    osc.frequency.value = freq;
    osc.type = 'sine';
    gain.gain.setValueAtTime(vol, 0);
    gain.gain.exponentialRampToValueAtTime(0.001, dur);
    osc.start(0);
    osc.stop(dur);
    return offline.startRendering();
  }

  private scheduler() {
    if (!this.ctx || !this.song || !this._isPlaying) return;
    if (this.clockStopped()) {
      this.interrupt('clock-stopped');
      return;
    }

    while (this.nextBeatTime < this.ctx.currentTime + this.SCHEDULE_AHEAD) {
      this.scheduleBeat(this.nextBeatTime);
      if (!this._isPlaying) break;
      this.advanceBeat();
    }
  }

  private scheduleBeat(time: number) {
    const step = this.step;
    if (!this.ctx || !step) return;
    const { section } = step;

    const ts = step.timeSignature;
    const accents = getAccentBeats(ts);
    const isAccent = accents.includes(this.beatInBar);
    const beatsPerBar = getBeatsPerBar(ts);

    let cueWord: string | undefined;
    if (section.cue && this.barInSection + 1 === section.cue.bar) {
      cueWord = section.cue.words[this.beatInBar];
      if (cueWord === SILENT_CUE) cueWord = undefined;
    }

    const lateMs = (this.ctx.currentTime - time) * 1000;
    if (lateMs > 1) {
      this.lateCount++;
      this.maxLateMs = Math.max(this.maxLateMs, lateMs);
    }

    this.playBuffer(isAccent ? clickAccentBuf : clickNormalBuf, time, 1.0);

    if (cueWord) {
      const cueBuf = getCueBuffer(cueWord);
      if (cueBuf) {
        this.playBuffer(cueBuf, time, 1.0);
      }
    }

    const beatInfo: BeatInfo = {
      sectionIndex: step.index,
      countIn: step.countIn,
      bpm: step.bpm,
      timeSignature: ts,
      sectionName: section.name,
      bar: this.barInSection + 1,
      totalBars: section.bars,
      beat: this.beatInBar + 1,
      totalBeats: beatsPerBar,
      isAccent,
      cueWord,
    };

    // Fire the UI when the click is *heard*, not when it is scheduled.
    const run = this.runId;
    const delayMs = Math.max(
      0,
      (time - this.ctx.currentTime + this.outputDelay()) * 1000
    );
    setTimeout(() => {
      if (this.runId === run) this.onBeat?.(beatInfo);
    }, delayMs);
  }

  /**
   * Seconds between ctx.currentTime and the sound reaching the speaker. Read
   * live on every beat so it follows route changes (e.g. Bluetooth headphones).
   */
  private outputDelay(): number {
    if (!COMPENSATE_OUTPUT_LATENCY || !this.ctx) return 0;
    const ctx = this.ctx as AudioContext & { outputLatency?: number };
    const total = (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
    return Number.isFinite(total) ? Math.min(Math.max(total, 0), 1) : 0;
  }

  private playBuffer(buffer: AudioBuffer | null, time: number, volume: number) {
    if (!buffer || !this.ctx || !this.out) return;
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(this.out);
    source.start(time);
  }

  private advanceBeat() {
    const step = this.step;
    if (!step) return;
    const beatsPerBar = getBeatsPerBar(step.timeSignature);
    const section = step.section;
    // The beat just played lasts as long as its own section's beats, even
    // when it is the last one before a tempo change.
    const secondsPerBeat = 60.0 / step.bpm;

    this.beatInBar++;
    if (this.beatInBar >= beatsPerBar) {
      this.beatInBar = 0;
      this.barInSection++;
      if (this.barInSection >= section.bars) {
        this.barInSection = 0;
        this.stepIdx++;
        if (this.stepIdx >= this.plan.length) {
          this._isPlaying = false;
          if (this.timerID !== null) {
            window.clearInterval(this.timerID);
            this.timerID = null;
          }
          allowSleep();
          this.reportLateClicks();
          const run = this.runId;
          setTimeout(() => {
            if (this.runId === run) this.onFinish?.();
          }, 100 + this.outputDelay() * 1000);
          return;
        }
      }
    }

    this.nextBeatTime += secondsPerBeat;
  }
}
