import { Capacitor, registerPlugin } from '@capacitor/core';
import type { BeatInfo } from './types';
import { signalFor, signalMs, type SignalLevel, type Strength } from './visualMode';
import { reportError } from './report';

/*
 * Vibration and the camera flash, on the beat. Native code (StageSignals in
 * the iOS and Android apps) does the work: the web's navigator.vibrate is
 * missing on iOS and too weak to feel on stage, and there is no web API for
 * the flash.
 */

interface SignalOptions {
  /** Vibrate for this long (ms), at this strength (0-1). */
  vibrateMs?: number;
  intensity?: number;
  /** Turn the flash on for this long (ms). */
  flashMs?: number;
}

interface StageSignalsPlugin {
  capabilities(): Promise<{ vibrate: boolean; flash: boolean }>;
  signal(options: SignalOptions): Promise<void>;
  /** Flash off, vibration stopped. Called whenever playing stops. */
  release(): Promise<void>;
}

const Native = registerPlugin<StageSignalsPlugin>('StageSignals');
const native = () => Capacitor.isNativePlatform();

export interface Capabilities {
  vibrate: boolean;
  flash: boolean;
}

let capabilities: Promise<Capabilities> | null = null;

/** What this phone can do. Simulators have neither. */
export function signalCapabilities(): Promise<Capabilities> {
  capabilities ??= native()
    ? Native.capabilities().catch((e) => {
        reportError(e, 'signals.capabilities');
        return { vibrate: false, flash: false };
      })
    : Promise.resolve({
        vibrate: typeof navigator !== 'undefined' && 'vibrate' in navigator,
        flash: false,
      });
  return capabilities;
}

/*
 * A beat comes every ~100-1000 ms, so a failing call would fail on every
 * beat. Report the first failure of a run only.
 */
let reported = false;

const INTENSITY: Record<Strength, number> = { light: 0.55, strong: 1, long: 1 };

/** Call on every beat, as it is heard. Does nothing if both are off. */
export function signalBeat(beat: BeatInfo, vibrate: SignalLevel, flash: SignalLevel): void {
  const buzz = signalFor(beat, vibrate);
  const light = signalFor(beat, flash);
  if (!buzz && !light) return;

  if (!native()) {
    if (buzz && 'vibrate' in navigator) navigator.vibrate(signalMs(buzz, beat.bpm));
    return;
  }
  const options: SignalOptions = {};
  if (buzz) {
    options.vibrateMs = signalMs(buzz, beat.bpm);
    options.intensity = INTENSITY[buzz];
  }
  // A flash needs to be a little longer than a vibration to be seen.
  if (light) options.flashMs = Math.round(signalMs(light, beat.bpm) * 1.5);
  Native.signal(options).catch((e) => {
    if (reported) return;
    reported = true;
    reportError(e, 'signals.beat');
  });
}

/** Flash off, and ready to report again. Safe to call any time. */
export function releaseSignals(): void {
  reported = false;
  if (!native()) return;
  Native.release().catch((e) => reportError(e, 'signals.release'));
}
