import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BeatInfo, Song } from '../types';
import { getAccentBeats, getBeatsPerBar, type TimeSignature } from '../types';
import { formatDuration, sectionBpm, sectionMeter, songSeconds, timingLabel } from '../playback';
import {
  countdown,
  nameFontSize,
  ONE_LINE_MAX,
  sectionColor,
  type SectionColor,
  type SignalLevel,
  type VisualSettings,
} from '../visualMode';
import type { Capabilities } from '../stageSignals';
import Sheet from './Sheet';

/*
 * Visual mode: the whole screen, readable from a few metres, for players
 * who can't wear a click. Top half: where you are. Bottom half: what's next,
 * counted down in bars, and on the last bar in beats ("CHORUS in 3, 2, 1").
 * Each kind of section has its own colour, so a glance is enough.
 */

interface Props {
  song: Song;
  nextSong: Song | null;
  listName: string;
  /** "Friday gig · 2 of 5", when playing through a list. */
  position: string | null;
  canPrev: boolean;
  beat: BeatInfo | null;
  beatKey: number;
  playing: boolean;
  finished: boolean;
  startFrom: number;
  settings: VisualSettings;
  capabilities: Capabilities;
  onSettings: (settings: VisualSettings) => void;
  onPlay: () => void;
  onStop: () => void;
  onPrevSong: () => void;
  onNextSong: (autoplay?: boolean) => void;
  onExit: () => void;
}

function useLandscape(): boolean {
  const query = '(orientation: landscape)';
  const [landscape, setLandscape] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const change = () => setLandscape(list.matches);
    list.addEventListener('change', change);
    return () => list.removeEventListener('change', change);
  }, []);
  return landscape;
}

export default function VisualMode(props: Props) {
  const { song, beat, beatKey, playing, finished, startFrom, settings } = props;
  const landscape = useLandscape();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const start = song.sections[startFrom] ?? song.sections[0];
  const section = beat ? song.sections[beat.sectionIndex] : start;
  const color = sectionColor(section.name);
  const ts: TimeSignature = beat?.timeSignature ?? sectionMeter(song, section);
  const bpm = beat?.bpm ?? sectionBpm(song, section);
  const done = finished && !playing;

  const pulseStyle = beat && {
    background: color.main,
    '--pulse': beat.beat === 1 ? 0.3 : 0.13,
    '--pulse-ms': `${Math.round(Math.min(260, 36000 / beat.bpm))}ms`,
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visual mode"
      className="visual-bg fixed inset-0 z-30 flex flex-col overflow-hidden text-white"
      style={{
        padding: 'var(--sat) var(--sar) var(--sab) var(--sal)',
        backgroundColor: '#020617',
        backgroundImage: `radial-gradient(130% 75% at 50% 0%, ${done ? '#1e293b' : color.deep} 0%, #020617 75%)`,
      }}
    >
      {settings.pulse && pulseStyle && (
        <div
          key={beatKey}
          className="visual-pulse absolute inset-0 pointer-events-none"
          style={pulseStyle as CSSProperties}
          aria-hidden
        />
      )}

      <TopBar {...props} onOpenSettings={() => setSettingsOpen(true)} />

      <div className="relative flex-1 min-h-0 flex flex-col landscape:flex-row gap-3 px-4 pb-3">
        <div className="flex-[1.15] min-h-0 min-w-0 flex flex-col justify-center [container-type:inline-size]">
          <div className="flex items-baseline justify-between gap-3 text-sm font-bold uppercase tracking-[0.2em]">
            <span style={{ color: beat?.countIn ? '#fbbf24' : done ? '#4ade80' : color.main }}>
              {beat?.countIn
                ? 'Count-in'
                : beat
                  ? 'Now'
                  : playing
                    ? 'Starting…'
                    : done
                      ? 'Finished'
                      : startFrom > 0
                        ? 'Start from'
                        : 'Ready'}
            </span>
            {!done && <span className="text-white/60 tracking-normal tabular-nums">{timingLabel(bpm, ts)}</span>}
          </div>

          <h2
            className={`font-black uppercase leading-none tracking-tight mt-1 ${
              section.name.trim().length > ONE_LINE_MAX ? 'break-words line-clamp-2' : 'whitespace-nowrap'
            }`}
            style={{ fontSize: nameFontSize(done ? 'Done' : section.name, landscape), color: done ? '#e2e8f0' : color.main }}
          >
            {done ? 'Done' : section.name}
          </h2>

          {/* Kept in place when done (hidden), so nothing jumps. */}
          <div className={done ? 'invisible' : ''}>
            <Bars beat={beat} bars={section.bars} color={color} />
            <Beats ts={ts} beat={beat} color={color} />
          </div>
        </div>

        <NextPanel {...props} />
      </div>

      <Controls {...props} color={color} start={start.name} />

      {settingsOpen && (
        <VisualSettingsSheet
          settings={settings}
          capabilities={props.capabilities}
          onChange={props.onSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>,
    document.body
  );
}

function TopBar(props: Props & { onOpenSettings: () => void }) {
  const { song, position, settings, nextSong, canPrev } = props;
  const roundButton =
    'w-11 h-11 flex-shrink-0 rounded-full flex items-center justify-center text-white/80 bg-white/10 active:bg-white/20 disabled:opacity-20';
  return (
    <div className="relative flex items-center gap-2 px-3 pt-2 pb-1">
      <button onClick={props.onExit} className={roundButton} aria-label="Leave Visual mode">
        <CloseIcon />
      </button>
      {position && (
        <button onClick={props.onPrevSong} disabled={!canPrev} className={`${roundButton} text-2xl`} aria-label="Previous song">
          ‹
        </button>
      )}
      <div className="flex-1 min-w-0 text-center">
        {position && (
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/45 truncate">{position}</p>
        )}
        <p className="font-semibold text-white/80 truncate">{song.name}</p>
      </div>
      {position && (
        <button
          onClick={() => props.onNextSong()}
          disabled={!nextSong}
          className={`${roundButton} text-2xl`}
          aria-label="Next song"
        >
          ›
        </button>
      )}
      <button
        onClick={props.onOpenSettings}
        className="h-11 px-3 flex-shrink-0 rounded-full flex items-center gap-2 text-white/80 bg-white/10 active:bg-white/20"
        aria-label="Visual mode settings"
      >
        {/* What's on, at a glance: easy to forget the click is silent. */}
        {!settings.sound && <SpeakerOffIcon />}
        {settings.vibrate !== 'off' && <VibrateIcon />}
        {settings.flash !== 'off' && <FlashIcon />}
        {settings.sound && settings.vibrate === 'off' && settings.flash === 'off' && <SlidersIcon />}
      </button>
    </div>
  );
}

/** One block per bar of the section: how far through it you are. */
function Bars({ beat, bars, color }: { beat: BeatInfo | null; bars: number; color: SectionColor }) {
  const bar = beat && !beat.countIn ? beat.bar : 0;
  return (
    <div className="mt-4 landscape:mt-3">
      <div className="flex justify-between text-sm text-white/55 tabular-nums mb-1.5">
        <span>{bar ? `Bar ${bar} of ${bars}` : `${bars} bars`}</span>
        {bar > 0 && bar === bars && <span>last bar</span>}
      </div>
      {bars <= 16 ? (
        <div className="flex gap-1">
          {Array.from({ length: bars }, (_, i) => (
            <div
              key={i}
              className="h-2.5 flex-1 rounded-full transition-colors duration-150"
              style={{
                background: i + 1 === bar ? color.main : i + 1 < bar ? `${color.main}66` : 'rgba(255,255,255,0.1)',
              }}
            />
          ))}
        </div>
      ) : (
        <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full transition-[width] duration-200"
            style={{ width: `${(bar / bars) * 100}%`, background: color.main }}
          />
        </div>
      )}
    </div>
  );
}

/** The bar's beats as wide blocks, grouped like the meter (2+2+3...). */
function Beats({ ts, beat, color }: { ts: TimeSignature; beat: BeatInfo | null; color: SectionColor }) {
  const beats = getBeatsPerBar(ts);
  const accents = getAccentBeats(ts);
  const lit = beat?.countIn ? '#fbbf24' : color.main;
  return (
    <div className="flex mt-4 landscape:mt-3 h-[min(9vh,64px)] landscape:h-[min(14vh,64px)] gap-1.5" aria-hidden>
      {Array.from({ length: beats }, (_, i) => {
        const now = beat?.beat === i + 1;
        const group = i > 0 && accents.includes(i) && accents.length > 1;
        return (
          <div
            key={i}
            className={`flex-1 rounded-xl flex items-center justify-center font-black tabular-nums transition-colors duration-75 ${
              group ? 'ml-2' : ''
            } ${beats > 9 ? 'text-sm' : 'text-xl'}`}
            style={{
              background: now ? lit : 'rgba(255,255,255,0.08)',
              color: now ? '#020617' : 'rgba(255,255,255,0.35)',
            }}
          >
            {i + 1}
          </div>
        );
      })}
    </div>
  );
}

/** What's next: in bars, then on the last bar in beats, in its own colour. */
function NextPanel(props: Props) {
  const { song, beat, beatKey, playing, finished, startFrom, nextSong, listName } = props;
  // Text is sized to the panel itself (cqw/cqh), so it always fits: the
  // panel's room changes a lot between phones, and portrait and landscape.
  const box = 'flex-1 landscape:flex-[0.85] min-h-0 min-w-0 rounded-3xl px-5 py-4 flex flex-col justify-center overflow-hidden [container-type:size]';
  const quiet = { background: 'rgba(255,255,255,0.06)' };
  const nameSize = 'min(12cqw, 15cqh)';
  const bigNumber = 'min(34cqw, 38cqh)';
  const countNumber = 'min(45cqw, 48cqh)';

  if (!beat) {
    if (playing) {
      return (
        <div className={box} style={quiet}>
          <p className="text-white/60 text-lg">Starting…</p>
        </div>
      );
    }
    if (finished) {
      return (
        <div className={box} style={quiet}>
          {nextSong ? (
            <>
              <Small>Up next in {listName}</Small>
              <p className="font-black leading-tight line-clamp-2 mt-1" style={{ fontSize: nameSize }}>
                {nextSong.name}
              </p>
              <p className="text-white/55 mt-2 text-lg">
                {timingLabel(nextSong.bpm, nextSong.timeSignature)} · {formatDuration(songSeconds(nextSong))}
              </p>
            </>
          ) : (
            <>
              <Small>That’s the song</Small>
              <p className="text-white/70 text-lg mt-2">Play it again, or leave Visual mode to pick another.</p>
            </>
          )}
        </div>
      );
    }
    const first = song.sections[startFrom] ?? song.sections[0];
    const then = song.sections[startFrom + 1];
    return (
      <div className={box} style={quiet}>
        <Small>Then</Small>
        {then ? (
          <p className="font-black uppercase leading-tight truncate mt-1" style={{ fontSize: nameSize, color: sectionColor(then.name).main }}>
            {then.name}
          </p>
        ) : (
          <p className="font-black uppercase mt-1" style={{ fontSize: nameSize }}>End</p>
        )}
        <p className="text-white/55 mt-2 text-lg">
          {first.bars} bars of {first.name} first · {formatDuration(songSeconds(song, startFrom))} in all
        </p>
      </div>
    );
  }

  const next = countdown(song, beat);
  const counting = beat.countIn || next.lastBar;

  if (counting) {
    // The last bar: the panel takes the colour of what's coming, and counts the beats.
    return (
      <div className={`${box} visual-bg items-center text-center`} style={{ background: next.color.main, color: '#020617' }}>
        <p className="font-black uppercase leading-none truncate max-w-full" style={{ fontSize: nameSize }}>
          {next.target}
        </p>
        <p className="font-bold uppercase tracking-[0.25em] opacity-70" style={{ fontSize: 'min(5cqw, 7cqh)' }}>in</p>
        <p
          key={beatKey}
          className="visual-count font-black tabular-nums leading-[0.85]"
          style={{ fontSize: countNumber }}
          aria-live="off"
        >
          {next.beatsLeft}
        </p>
        {next.change && (
          <p className="font-bold text-base mt-1">→ {timingLabel(next.change.bpm, next.change.timeSignature)}</p>
        )}
      </div>
    );
  }

  return (
    <div className={box} style={quiet}>
      <Small>Next</Small>
      <p
        className="font-black uppercase leading-none truncate mt-1.5"
        style={{ fontSize: nameSize, color: next.color.main }}
      >
        {next.target}
      </p>
      <div className="flex items-baseline gap-3 mt-1">
        <span className="text-white/60 font-semibold" style={{ fontSize: 'min(7cqw, 9cqh)' }}>in</span>
        <span className="font-black tabular-nums leading-none" style={{ fontSize: bigNumber }}>
          {next.barsLeft}
        </span>
        <span className="text-white/60 font-semibold" style={{ fontSize: 'min(7cqw, 9cqh)' }}>
          {next.barsLeft === 1 ? 'bar' : 'bars'}
        </span>
      </div>
      {next.change && (
        <p className="self-start mt-2 px-3 py-1 rounded-lg bg-amber-400/15 border border-amber-400/50 text-amber-300 font-bold tabular-nums">
          → {timingLabel(next.change.bpm, next.change.timeSignature)}
        </p>
      )}
    </div>
  );
}

const Small = ({ children }: { children: ReactNode }) => (
  <p className="text-sm font-bold uppercase tracking-[0.2em] text-white/50 truncate">{children}</p>
);

function Controls(props: Props & { color: SectionColor; start: string }) {
  const { playing, finished, nextSong, startFrom, color, start } = props;
  const big = 'py-4 short:py-3 rounded-2xl text-xl font-bold truncate px-4';
  return (
    <div className="relative px-4 pb-4 pt-1 flex gap-2">
      {playing ? (
        // Quiet on purpose: it's the one thing not to tap by mistake.
        <button onClick={props.onStop} className={`${big} flex-1 bg-white/10 border border-white/15 text-white/85 active:bg-white/20`}>
          ■  Stop
        </button>
      ) : finished && nextSong ? (
        <>
          <button onClick={props.onPlay} className={`${big} bg-white/10 border border-white/15 text-white/85 active:bg-white/20`}>
            ↺ Again
          </button>
          <button onClick={() => props.onNextSong(true)} className={`${big} flex-1 min-w-0 bg-white text-slate-950 active:bg-white/80`}>
            ▶  Next song
          </button>
        </>
      ) : (
        <button
          onClick={props.onPlay}
          className={`${big} flex-1 text-slate-950 active:opacity-80`}
          style={{ background: finished ? '#e2e8f0' : color.main }}
        >
          {finished ? '↺  Play again' : startFrom > 0 ? `▶  Play from ${start}` : '▶  Play'}
        </button>
      )}
    </div>
  );
}

// ── Settings ────────────────────────────────────────────────────────────────

function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={props.label} className="flex p-1 rounded-xl bg-slate-900 border border-slate-700">
      {props.options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={props.value === o.value}
          disabled={props.disabled}
          onClick={() => props.onChange(o.value)}
          className={`flex-1 py-2.5 rounded-lg text-sm font-semibold transition-colors disabled:opacity-40 ${
            props.value === o.value ? 'bg-indigo-600 text-white' : 'text-slate-300'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const LEVELS: { value: SignalLevel; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'bars', label: 'Each bar' },
  { value: 'beats', label: 'Each beat' },
];

function Setting(props: { icon: ReactNode; title: string; help: string; children: ReactNode }) {
  return (
    <div className="py-3 border-b border-slate-700/70 last:border-0">
      <div className="flex items-center gap-2 font-semibold text-slate-100">
        <span className="text-slate-300">{props.icon}</span>
        {props.title}
      </div>
      <p className="text-sm text-slate-400 mt-0.5 mb-2.5">{props.help}</p>
      {props.children}
    </div>
  );
}

export function VisualSettingsSheet(props: {
  settings: VisualSettings;
  capabilities: Capabilities;
  onChange: (settings: VisualSettings) => void;
  onClose: () => void;
}) {
  const { settings, capabilities, onChange } = props;
  const set = (change: Partial<VisualSettings>) => onChange({ ...settings, ...change });
  return (
    <Sheet title="See and feel the beat" onClose={props.onClose}>
      <Setting
        icon={<SpeakerOffIcon />}
        title="Click sound"
        help="Silent keeps exact time: only the screen, vibration and flash show the beat. Applies in the normal view too."
      >
        <Segmented
          label="Click sound"
          value={settings.sound ? 'on' : 'off'}
          options={[
            { value: 'on', label: 'Out loud' },
            { value: 'off', label: 'Silent' },
          ]}
          onChange={(v) => set({ sound: v === 'on' })}
        />
      </Setting>
      <Setting icon={<PulseIcon />} title="Screen pulse" help="The screen lights up softly on each beat, more on beat 1.">
        <Segmented
          label="Screen pulse"
          value={settings.pulse ? 'on' : 'off'}
          options={[
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ]}
          onChange={(v) => set({ pulse: v === 'on' })}
        />
      </Setting>
      <Setting
        icon={<VibrateIcon />}
        title="Vibration"
        help={
          capabilities.vibrate
            ? 'Feel it with the phone in a pocket. A long buzz when a section starts, and every beat of the bar before it.'
            : 'This device can’t vibrate.'
        }
      >
        <Segmented
          label="Vibration"
          value={settings.vibrate}
          options={LEVELS}
          disabled={!capabilities.vibrate}
          onChange={(v) => set({ vibrate: v })}
        />
      </Setting>
      <Setting
        icon={<FlashIcon />}
        title="Camera flash"
        help={
          capabilities.flash
            ? 'For the band to see across the stage. It’s on the back: on a music stand it faces the audience.'
            : 'This device has no flash.'
        }
      >
        <Segmented
          label="Camera flash"
          value={settings.flash}
          options={LEVELS}
          disabled={!capabilities.flash}
          onChange={(v) => set({ flash: v })}
        />
      </Setting>
    </Sheet>
  );
}

// ── Icons ───────────────────────────────────────────────────────────────────

const icon = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

const CloseIcon = () => (
  <svg {...icon}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
const SpeakerOffIcon = () => (
  <svg {...icon}>
    <path d="M11 5L6 9H3v6h3l5 4V5z" />
    <path d="M22 9l-6 6M16 9l6 6" />
  </svg>
);
const VibrateIcon = () => (
  <svg {...icon}>
    <rect x="8" y="4" width="8" height="16" rx="2" />
    <path d="M4 8v8M20 8v8" />
  </svg>
);
const FlashIcon = () => (
  <svg {...icon}>
    <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
  </svg>
);
const PulseIcon = () => (
  <svg {...icon}>
    <path d="M3 12h4l3-7 4 14 3-7h4" />
  </svg>
);
const SlidersIcon = () => (
  <svg {...icon}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);

/** For the player's header: opens Visual mode. */
export const VisualModeIcon = () => (
  <svg {...icon} width={22} height={22}>
    <rect x="3" y="4" width="18" height="13" rx="2" />
    <path d="M7 10.5h10M9 21h6M12 17v4" />
  </svg>
);
