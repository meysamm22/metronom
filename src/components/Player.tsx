import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioEngine } from '../audioEngine';
import type { BeatInfo, Section, Song } from '../types';
import { getAccentBeats, getBeatsPerBar, type TimeSignature } from '../types';
import { reportError } from '../report';
import {
  formatDuration,
  hasOwnTiming,
  sectionBpm,
  sectionMeter,
  songSeconds,
  timingLabel,
} from '../playback';
import { countInPreferred, setCountInPreferred } from '../preferences';
import { loadVisualSettings, saveVisualSettings, type VisualSettings } from '../visualMode';
import { recordPlay } from '../appFeedback';
import { releaseSignals, signalBeat, signalCapabilities, type Capabilities } from '../stageSignals';
import VisualMode, { VisualModeIcon, VisualSettingsSheet } from './VisualMode';

interface Notice {
  kind: 'error' | 'warning';
  text: string;
}

const INTERRUPTED_NOTICE: Notice = {
  kind: 'error',
  text: 'The audio was interrupted (for example by a phone call), so the click stopped. Tap Play to start the song again.',
};

const LOCKED_NOTICE: Notice = {
  kind: 'warning',
  text: 'The song stopped because the phone was locked or you left the app. Tap Play to start again.',
};

interface Props {
  /** The list the song was picked from, to go to the next or previous one. */
  queue: Song[];
  startIndex: number;
  listName: string;
  onBack: () => void;
}

/**
 * Two parts: a "stage" at the top that can be read from a few metres away
 * (where you are, the beat, what's next) and the song's sections below.
 * Tap a section to start from it; while playing, tap one to jump to it.
 */
export default function Player({ queue, startIndex, listName, onBack }: Props) {
  const [index, setIndex] = useState(startIndex);
  const song = queue[index];
  const nextSong = queue[index + 1] ?? null;
  const engineRef = useRef<AudioEngine | null>(null);
  const [playing, setPlaying] = useState(false);
  const [beat, setBeat] = useState<BeatInfo | null>(null);
  const [finished, setFinished] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [startFrom, setStartFrom] = useState(0);
  const [countIn, setCountIn] = useState(countInPreferred);
  /** Bumped by every Play/Stop tap, so a slow failed start can't stop a newer one. */
  const attemptRef = useRef(0);
  /** When the playing run started (ms), to count it as a play when it ends. */
  const runStartRef = useRef<number | null>(null);
  /** Ends the run: a song played to the end or long enough counts toward the rating prompt. */
  const endRun = useCallback((finished: boolean) => {
    const start = runStartRef.current;
    runStartRef.current = null;
    if (start !== null) recordPlay((performance.now() - start) / 1000, finished);
  }, []);
  const beatKeyRef = useRef(0);
  const [beatKey, setBeatKey] = useState(0);
  /** Visual mode, and how the beat is shown and felt (in both views). */
  const [visual, setVisual] = useState<VisualSettings>(loadVisualSettings);
  const visualRef = useRef(visual);
  const [capabilities, setCapabilities] = useState<Capabilities>({ vibrate: false, flash: false });
  const [signalsOpen, setSignalsOpen] = useState(false);

  useEffect(() => {
    const engine = new AudioEngine();
    engineRef.current = engine;
    void signalCapabilities().then(setCapabilities);
    return () => {
      engine.stop();
      releaseSignals();
    };
  }, []);

  const handleBeat = useCallback((info: BeatInfo) => {
    // Straight away, not after React has drawn: it's already the heard time.
    const { vibrate, flash } = visualRef.current;
    signalBeat(info, vibrate, flash);
    setBeat(info);
    beatKeyRef.current++;
    setBeatKey(beatKeyRef.current);
  }, []);

  const handleFinish = useCallback(() => {
    releaseSignals();
    endRun(true);
    setPlaying(false);
    setFinished(true);
    setBeat(null);
  }, [endRun]);

  const handleInterrupted = useCallback(() => {
    releaseSignals();
    endRun(false);
    setPlaying(false);
    setBeat(null);
    // Locking the phone can take the audio away before the page hears it is
    // hidden; then it isn't a phone call.
    setNotice(document.hidden ? LOCKED_NOTICE : INTERRUPTED_NOTICE);
  }, [endRun]);

  useEffect(() => {
    engineRef.current?.setCallbacks(handleBeat, handleFinish, handleInterrupted);
  }, [handleBeat, handleFinish, handleInterrupted]);

  const stop = useCallback(() => {
    attemptRef.current++;
    endRun(false);
    engineRef.current?.stop();
    releaseSignals();
    setPlaying(false);
    setBeat(null);
  }, [endRun]);

  // Locking the phone stops the song: with the screen off nobody sees the
  // cues, and a click that went on in the dark would surprise the band. The
  // systems only say the app is no longer on screen, so leaving the app
  // stops it too.
  useEffect(() => {
    if (!playing) return;
    const onVisibility = () => {
      if (!document.hidden) return;
      stop();
      setNotice(LOCKED_NOTICE);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [playing, stop]);

  const changeVisual = (next: VisualSettings) => {
    visualRef.current = next;
    setVisual(next);
    saveVisualSettings(next);
    engineRef.current?.setMuted(!next.sound);
    // Don't leave the flash on, or a buzz going, when turned off mid-beat.
    if (next.flash === 'off' || next.vibrate === 'off') releaseSignals();
  };

  const play = async (from: number, target: Song = song) => {
    const engine = engineRef.current;
    if (!engine) return;
    const attempt = ++attemptRef.current;
    // Jumping to another section ends one run and starts the next.
    endRun(false);
    setFinished(false);
    setNotice(null);
    setBeat(null);
    setPlaying(true);
    try {
      const missing = await engine.start(target, {
        from,
        countIn: from > 0 && countIn,
        muted: !visualRef.current.sound,
      });
      if (attempt === attemptRef.current) runStartRef.current = performance.now();
      if (missing.length && attempt === attemptRef.current) {
        setNotice({
          kind: 'warning',
          text: `Couldn't load the ${missing.join(', ')} cue${
            missing.length > 1 ? 's' : ''
          }. The click still plays.`,
        });
      }
    } catch (e) {
      reportError(e, 'player.start', {
        bpm: target.bpm,
        timeSignature: target.timeSignature,
        from,
      });
      if (attempt !== attemptRef.current) return;
      // Without this the button would say "Stop" while nothing plays.
      engine.stop();
      releaseSignals();
      setPlaying(false);
      setBeat(null);
      setNotice({
        kind: 'error',
        text: "Couldn't start the audio. Tap Play to try again. If it keeps happening, close and reopen the app.",
      });
    }
  };

  const chooseSection = (index: number) => {
    setStartFrom(index);
    setFinished(false);
    // While playing, jump there straight away.
    if (playing) void play(index);
  };

  /** Another song in the list. Keeps playing if it was, from its start. */
  const goTo = (to: number, autoplay = playing) => {
    if (!queue[to]) return;
    stop();
    setIndex(to);
    setStartFrom(0);
    setFinished(false);
    setNotice(null);
    if (autoplay) void play(0, queue[to]);
  };

  const toggleCountIn = (on: boolean) => {
    setCountIn(on);
    setCountInPreferred(on);
  };

  const current = beat?.sectionIndex ?? null;
  const start = song.sections[startFrom] ?? song.sections[0];

  return (
    <div className="flex flex-col h-full bg-slate-900">
      {/* Header */}
      <div className="flex items-center px-4 py-3 border-b border-slate-800">
        <button
          onClick={() => {
            stop();
            onBack();
          }}
          className="text-slate-400 hover:text-white mr-3 text-2xl leading-none p-1 -ml-1"
          aria-label="Back to songs"
        >
          ←
        </button>
        <div className="flex-1 min-w-0">
          {queue.length > 1 && (
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-indigo-300/90 truncate">
              {listName} · {index + 1} of {queue.length}
            </p>
          )}
          <h1 className="text-lg font-bold truncate">{song.name}</h1>
          <p className="text-sm text-slate-400 truncate">
            {timingLabel(song.bpm, song.timeSignature)} · {song.sections.length} sections ·{' '}
            {formatDuration(songSeconds(song))}
          </p>
        </div>
        <button
          onClick={() => changeVisual({ ...visual, open: true })}
          className="ml-2 h-10 min-w-10 px-2.5 flex-shrink-0 rounded-full flex items-center justify-center gap-1.5 text-sm font-semibold text-indigo-200 bg-indigo-500/15 border border-indigo-400/40 active:bg-indigo-500/30"
          aria-label="Visual mode: the song full screen, for playing without a click"
        >
          <VisualModeIcon />
          {/* With the song arrows too, the title needs the room. */}
          {queue.length < 2 && <span className="short:hidden">Visual</span>}
        </button>
        {queue.length > 1 && (
          <div className="flex items-center ml-1 -mr-1 flex-shrink-0">
            <button
              onClick={() => goTo(index - 1)}
              disabled={index === 0}
              className="w-10 h-10 rounded-full text-2xl leading-none text-slate-300 active:bg-slate-800 disabled:opacity-25"
              aria-label="Previous song"
            >
              ‹
            </button>
            <button
              onClick={() => goTo(index + 1)}
              disabled={!nextSong}
              className="w-10 h-10 rounded-full text-2xl leading-none text-slate-300 active:bg-slate-800 disabled:opacity-25"
              aria-label="Next song"
            >
              ›
            </button>
          </div>
        )}
      </div>

      <Stage
        key={`stage-${song.id}`}
        song={song}
        nextSong={nextSong}
        listName={listName}
        beat={beat}
        beatKey={beatKey}
        playing={playing}
        finished={finished}
        startFrom={startFrom}
        countIn={countIn}
        onCountIn={toggleCountIn}
        onFromTop={() => setStartFrom(0)}
        silent={!visual.sound}
        onSignals={() => setSignalsOpen(true)}
      />

      <SectionList
        key={`sections-${song.id}`}
        song={song}
        current={current}
        countingIn={!!beat?.countIn}
        bar={beat?.bar ?? 0}
        startFrom={startFrom}
        playing={playing}
        onChoose={chooseSection}
      />

      {/* Play button */}
      <div className="px-4 pb-6 pt-3 short:pb-3 short:pt-2 border-t border-slate-800">
        {notice && (
          <div
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={`mb-3 px-4 py-3 rounded-xl text-sm border ${
              notice.kind === 'error'
                ? 'bg-red-950/60 border-red-800 text-red-200'
                : 'bg-amber-950/50 border-amber-800 text-amber-200'
            }`}
          >
            {notice.text}
          </div>
        )}
        {finished && !playing && nextSong ? (
          // The song is over: going on through the list is the likely next step.
          <div className="flex gap-2">
            <button
              onClick={() => void play(startFrom)}
              className="px-5 py-5 short:py-3.5 rounded-2xl text-base font-bold bg-slate-800 border border-slate-700 text-slate-200 active:bg-slate-700"
              aria-label={`Play ${song.name} again`}
            >
              ↺ Again
            </button>
            <button
              onClick={() => goTo(index + 1, true)}
              className="flex-1 min-w-0 py-5 short:py-3.5 px-4 rounded-2xl text-xl font-bold bg-indigo-600 active:bg-indigo-800 text-white truncate"
            >
              ▶  Next: {nextSong.name}
            </button>
          </div>
        ) : (
          <button
            onClick={() => (playing ? stop() : void play(startFrom))}
            className={`w-full py-5 short:py-3.5 rounded-2xl text-xl font-bold transition-colors truncate px-4 ${
              playing
                ? 'bg-red-600 hover:bg-red-700 active:bg-red-800 text-white'
                : 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white'
            }`}
          >
            {playing ? '■  Stop' : startFrom > 0 ? `▶  Play from ${start.name}` : '▶  Play'}
          </button>
        )}
      </div>

      {visual.open && (
        <VisualMode
          key={`visual-${song.id}`}
          song={song}
          nextSong={nextSong}
          listName={listName}
          position={queue.length > 1 ? `${listName} · ${index + 1} of ${queue.length}` : null}
          canPrev={index > 0}
          beat={beat}
          beatKey={beatKey}
          playing={playing}
          finished={finished}
          startFrom={startFrom}
          settings={visual}
          capabilities={capabilities}
          onSettings={changeVisual}
          onPlay={() => void play(startFrom)}
          onStop={stop}
          onPrevSong={() => goTo(index - 1)}
          onNextSong={(autoplay) => goTo(index + 1, autoplay)}
          onExit={() => changeVisual({ ...visual, open: false })}
        />
      )}
      {signalsOpen && (
        <VisualSettingsSheet
          settings={visual}
          capabilities={capabilities}
          onChange={changeVisual}
          onClose={() => setSignalsOpen(false)}
        />
      )}
    </div>
  );
}

interface StageProps {
  song: Song;
  nextSong: Song | null;
  listName: string;
  beat: BeatInfo | null;
  beatKey: number;
  playing: boolean;
  finished: boolean;
  startFrom: number;
  countIn: boolean;
  onCountIn: (on: boolean) => void;
  onFromTop: () => void;
  /** The click is muted (set in Visual mode): shown, as it's easy to forget. */
  silent: boolean;
  onSignals: () => void;
}

/** The part to watch while playing: big, and the same layout in every state. */
function Stage(props: StageProps) {
  const { song, beat, beatKey, playing, finished, startFrom } = props;
  const start = song.sections[startFrom] ?? song.sections[0];
  const section: Section = beat ? song.sections[beat.sectionIndex] : start;
  const ts: TimeSignature = beat?.timeSignature ?? sectionMeter(song, section);
  const bpm = beat?.bpm ?? sectionBpm(song, section);

  let label = 'Ready';
  let labelColor = 'text-slate-400';
  if (beat?.countIn) {
    label = 'Count-in';
    labelColor = 'text-amber-400';
  } else if (beat) {
    label = 'Now playing';
    labelColor = 'text-indigo-300';
  } else if (playing) {
    label = 'Starting…';
  } else if (finished) {
    label = 'Finished';
    labelColor = 'text-green-400';
  }

  return (
    <section
      aria-label="Now playing"
      className="px-5 pt-4 pb-4 short:pt-3 short:pb-2 border-b border-slate-800 bg-gradient-to-b from-indigo-950/50 to-slate-900"
    >
      <div className="flex items-center justify-between gap-3">
        <span className={`text-xs font-bold tracking-[0.18em] uppercase ${labelColor}`}>
          {label}
        </span>
        <span className="flex items-center gap-2">
          {props.silent && (
            <button
              onClick={props.onSignals}
              className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold uppercase tracking-wider"
            >
              Silent
            </button>
          )}
          <span className="text-sm font-semibold tabular-nums text-slate-300">
            {timingLabel(bpm, ts)}
          </span>
        </span>
      </div>

      <h2 className="font-display text-[2.6rem] short:text-[2rem] leading-tight font-semibold text-slate-50 truncate mt-1">
        {finished && !playing ? 'That’s the song' : section.name}
      </h2>

      <BeatDots ts={ts} beat={beat} />

      {/* Fixed height, so nothing below moves when a cue appears. */}
      <div className="h-11 short:h-9 flex items-center mt-3 short:mt-2">
        {beat?.cueWord ? (
          <div
            key={beatKey}
            className="beat-pulse text-4xl font-black text-amber-400 tracking-wider uppercase leading-none"
          >
            {beat.cueWord}
          </div>
        ) : beat && !beat.countIn ? (
          <BarProgress bar={beat.bar} bars={beat.totalBars} />
        ) : beat?.countIn ? (
          <p className="text-amber-300/90 text-sm">One bar to count you in</p>
        ) : (
          <p className="text-slate-400 text-sm">
            {finished && !playing
              ? props.nextSong
                ? `Up next in ${props.listName}: ${props.nextSong.name}`
                : 'Tap Play to go again, or pick a section below.'
              : `${start.bars} bars · ${formatDuration(songSeconds(song, startFrom))} to the end`}
          </p>
        )}
      </div>

      <NextLine {...props} section={section} ts={ts} bpm={bpm} />
    </section>
  );
}

function BeatDots({ ts, beat }: { ts: TimeSignature; beat: BeatInfo | null }) {
  const beats = getBeatsPerBar(ts);
  const accents = getAccentBeats(ts);
  // 7+ dots don't fit a phone width at full size; 10+ need smaller still.
  const size =
    beats > 9
      ? 'w-6 h-6 text-[10px]'
      : beats > 6
        ? 'w-8 h-8 text-xs'
        : 'w-11 h-11 short:w-9 short:h-9 text-base';
  const gap = beats > 9 ? 'gap-1' : beats > 6 ? 'gap-1.5' : 'gap-3';
  const groupGap = beats > 6 ? 'ml-1.5' : 'ml-3';

  return (
    <div className={`flex items-center mt-3 short:mt-2 h-12 short:h-10 ${gap}`} aria-hidden>
      {Array.from({ length: beats }, (_, i) => {
        const now = beat?.beat === i + 1;
        const done = beat ? i + 1 < beat.beat : false;
        return (
          <div
            key={i}
            className={`${size} ${
              // Extra space before each group start shows 2+2+3 etc.
              i > 0 && accents.includes(i) && accents.length > 1 ? groupGap : ''
            } rounded-full flex items-center justify-center font-bold transition-all duration-75 ${
              now
                ? beat?.cueWord || beat?.countIn
                  ? 'bg-amber-500 text-black scale-110'
                  : 'bg-green-500 text-black scale-110'
                : done
                  ? 'bg-slate-600 text-slate-200'
                  : 'bg-slate-800 text-slate-500'
            }`}
          >
            {i + 1}
          </div>
        );
      })}
    </div>
  );
}

function BarProgress({ bar, bars }: { bar: number; bars: number }) {
  return (
    <div className="w-full">
      <div className="flex items-baseline justify-between">
        <span className="text-2xl short:text-xl font-semibold tabular-nums text-slate-100">
          Bar {bar}
          <span className="text-slate-500 text-lg"> / {bars}</span>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-800 mt-1.5 overflow-hidden">
        <div
          className="h-full rounded-full bg-indigo-500 transition-[width] duration-200"
          style={{ width: `${(bar / bars) * 100}%` }}
        />
      </div>
    </div>
  );
}

/** What comes after the current section, and if the tempo or meter changes. */
function NextLine(props: StageProps & { section: Section; ts: TimeSignature; bpm: number }) {
  const { song, beat, playing, finished, startFrom, countIn, onCountIn, onFromTop, ts, bpm } = props;

  // Before playing: the count-in setting, when starting mid-song.
  if (!beat && !playing) {
    if (finished || startFrom === 0) return <div className="h-9 short:h-8 mt-2 short:mt-1" />;
    return (
      <div className="h-9 short:h-8 mt-2 short:mt-1 flex items-center justify-between gap-3">
        <label className="flex items-center gap-2.5 text-sm text-slate-300">
          <input
            type="checkbox"
            checked={countIn}
            onChange={(e) => onCountIn(e.target.checked)}
            className="w-5 h-5 accent-amber-500"
          />
          Count-in bar first
        </label>
        <button onClick={onFromTop} className="text-sm text-indigo-300 active:text-indigo-100 py-2">
          Start from the top
        </button>
      </div>
    );
  }
  if (!beat) return <div className="h-9 short:h-8 mt-2 short:mt-1" />;

  if (beat.countIn) {
    return (
      <p className="h-9 short:h-8 mt-2 short:mt-1 flex items-center text-sm text-slate-300">
        Starts after this bar
      </p>
    );
  }

  const next = song.sections[beat.sectionIndex + 1];
  const barsLeft = beat.totalBars - beat.bar + 1;
  const when = barsLeft === 1 ? 'after this bar' : `in ${barsLeft} bars`;
  if (!next) {
    return (
      <p className="h-9 short:h-8 mt-2 short:mt-1 flex items-center text-sm text-slate-400">
        Last section · {barsLeft === 1 ? 'last bar' : `${barsLeft} bars left`}
      </p>
    );
  }
  const nextTs = sectionMeter(song, next);
  const nextBpm = sectionBpm(song, next);
  const changes = nextTs !== ts || Math.round(nextBpm) !== Math.round(bpm);
  return (
    <div className="h-9 short:h-8 mt-2 short:mt-1 flex items-center gap-2 text-sm min-w-0">
      <span className="text-slate-400 flex-shrink-0">Next</span>
      <span className="font-semibold text-slate-100 truncate">{next.name}</span>
      <span className="text-slate-400 flex-shrink-0">{when}</span>
      {changes && (
        <span className="ml-auto flex-shrink-0 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-semibold tabular-nums">
          → {timingLabel(nextBpm, nextTs)}
        </span>
      )}
    </div>
  );
}

interface ListProps {
  song: Song;
  current: number | null;
  countingIn: boolean;
  bar: number;
  startFrom: number;
  playing: boolean;
  onChoose: (index: number) => void;
}

/** The song's sections: tap one to start there, or to jump there while playing. */
function SectionList({ song, current, countingIn, bar, startFrom, playing, onChoose }: ListProps) {
  const list = useRef<HTMLOListElement>(null);

  // Keep the playing section in view.
  useEffect(() => {
    const area = list.current;
    const row = current === null ? null : area?.children[current];
    if (!area || !(row instanceof HTMLElement)) return;
    const top = row.offsetTop - area.offsetTop;
    if (top < area.scrollTop || top + row.offsetHeight > area.scrollTop + area.clientHeight) {
      area.scrollTo({ top: Math.max(0, top - 8), behavior: 'smooth' });
    }
  }, [current]);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <p className="px-5 pt-3 pb-2 short:pt-2 short:pb-1.5 text-xs text-slate-500">
        {playing ? 'Tap a section to jump to it' : 'Tap a section to start from it'}
      </p>
      <ol ref={list} className="flex-1 min-h-0 overflow-y-auto px-4 pb-3 space-y-2">
        {song.sections.map((section, i) => {
          const isCurrent = current === i;
          const isPast = current !== null && i < current;
          const isStart = current === null && i === startFrom;
          const own = hasOwnTiming(section);
          return (
            <li key={i}>
              <button
                onClick={() => onChoose(i)}
                aria-current={isCurrent ? 'step' : undefined}
                aria-pressed={!playing ? isStart : undefined}
                className={`relative w-full flex items-center gap-3 pl-3 pr-4 py-3 short:py-2 rounded-xl border text-left overflow-hidden transition-colors ${
                  isCurrent
                    ? countingIn
                      ? 'bg-amber-500/10 border-amber-500/60'
                      : 'bg-indigo-600/25 border-indigo-400'
                    : isStart
                      ? 'bg-indigo-600/15 border-indigo-500'
                      : 'bg-slate-800/60 border-slate-800 active:bg-slate-800'
                } ${isPast ? 'opacity-45' : ''}`}
              >
                <span
                  className={`w-7 h-7 flex-shrink-0 rounded-full flex items-center justify-center text-xs font-bold tabular-nums ${
                    isCurrent || isStart ? 'bg-indigo-500 text-white' : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {i + 1}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{section.name}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5 text-xs text-slate-400">
                    <span>{section.bars} bars</span>
                    {own && (
                      <span className="px-1.5 py-px rounded bg-amber-500/15 text-amber-300 font-semibold tabular-nums">
                        {timingLabel(sectionBpm(song, section), sectionMeter(song, section))}
                      </span>
                    )}
                    {section.cue && <span className="text-amber-400/90">Cue</span>}
                  </span>
                </span>
                {isStart && !playing && (
                  <span className="text-xs font-bold uppercase tracking-wider text-indigo-300">Start</span>
                )}
                {isCurrent && (
                  <span className={`text-xs font-bold uppercase tracking-wider ${countingIn ? 'text-amber-300' : 'text-indigo-200'}`}>
                    {countingIn ? 'Count-in' : 'Now'}
                  </span>
                )}
                {isCurrent && !countingIn && (
                  <span
                    className="absolute left-0 bottom-0 h-1 bg-indigo-400 transition-[width] duration-200"
                    style={{ width: `${(bar / section.bars) * 100}%` }}
                    aria-hidden
                  />
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
