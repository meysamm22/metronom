import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioEngine } from '../audioEngine';
import type { BeatInfo, Song } from '../types';
import { getBeatsPerBar, getAccentBeats } from '../types';
import { reportError } from '../report';

interface Notice {
  kind: 'error' | 'warning';
  text: string;
}

interface Props {
  song: Song;
  onBack: () => void;
}

export default function Player({ song, onBack }: Props) {
  const engineRef = useRef<AudioEngine | null>(null);
  const [playing, setPlaying] = useState(false);
  const [beatInfo, setBeatInfo] = useState<BeatInfo | null>(null);
  const [finished, setFinished] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  /** Bumped by every Play/Stop tap, so a slow failed start can't stop a newer one. */
  const attemptRef = useRef(0);
  const beatKeyRef = useRef(0);
  const [beatKey, setBeatKey] = useState(0);

  useEffect(() => {
    const engine = new AudioEngine();
    engineRef.current = engine;
    return () => engine.stop();
  }, []);

  const handleBeat = useCallback((info: BeatInfo) => {
    setBeatInfo(info);
    beatKeyRef.current++;
    setBeatKey(beatKeyRef.current);
  }, []);

  const handleFinish = useCallback(() => {
    setPlaying(false);
    setFinished(true);
    setBeatInfo(null);
  }, []);

  const handleInterrupted = useCallback(() => {
    setPlaying(false);
    setBeatInfo(null);
    setNotice({
      kind: 'error',
      text: 'The audio was interrupted (for example by a phone call), so the click stopped. Tap Play to start the song again.',
    });
  }, []);

  useEffect(() => {
    engineRef.current?.setCallbacks(handleBeat, handleFinish, handleInterrupted);
  }, [handleBeat, handleFinish, handleInterrupted]);

  const togglePlay = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    const attempt = ++attemptRef.current;

    if (playing) {
      engine.stop();
      setPlaying(false);
      setBeatInfo(null);
    } else {
      setFinished(false);
      setNotice(null);
      setPlaying(true);
      try {
        const missing = await engine.start(song);
        if (missing.length) {
          setNotice({
            kind: 'warning',
            text: `Couldn't load the ${missing.join(', ')} cue${
              missing.length > 1 ? 's' : ''
            }. The click still plays.`,
          });
        }
      } catch (e) {
        reportError(e, 'player.start', {
          bpm: song.bpm,
          timeSignature: song.timeSignature,
        });
        if (attempt !== attemptRef.current) return;
        // Without this the button would say "Stop" while nothing plays.
        engine.stop();
        setPlaying(false);
        setBeatInfo(null);
        setNotice({
          kind: 'error',
          text: "Couldn't start the audio. Tap Play to try again. If it keeps happening, close and reopen the app.",
        });
      }
    }
  };

  const beatsPerBar = getBeatsPerBar(song.timeSignature);
  const accents = getAccentBeats(song.timeSignature);
  // 7+ dots don't fit a phone width at full size; 10+ need smaller still.
  const dotSize =
    beatsPerBar > 9 ? 'w-6 h-6 text-[10px]' : beatsPerBar > 6 ? 'w-7 h-7 text-xs' : 'w-10 h-10 text-sm';
  const dotGap = beatsPerBar > 9 ? 'gap-1' : beatsPerBar > 6 ? 'gap-1.5' : 'gap-3';
  const groupGap = beatsPerBar > 6 ? 'ml-1.5' : 'ml-3';

  return (
    <div className="flex flex-col h-full bg-slate-900">
      {/* Header */}
      <div className="flex items-center px-4 py-3 border-b border-slate-700">
        <button
          onClick={() => {
            engineRef.current?.stop();
            onBack();
          }}
          className="text-slate-400 hover:text-white mr-3 text-2xl leading-none"
        >
          ←
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-bold truncate">{song.name}</h1>
          <p className="text-sm text-slate-400">
            {song.bpm} BPM · {song.timeSignature} · {song.sections.length} sections
          </p>
        </div>
      </div>

      {/* Section overview */}
      <div className="px-4 py-3 border-b border-slate-800 overflow-x-auto">
        <div className="flex gap-2">
          {song.sections.map((section, i) => {
            const isActive = beatInfo?.sectionIndex === i;
            const isPast = beatInfo ? beatInfo.sectionIndex > i : false;
            return (
              <div
                key={i}
                className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-indigo-600 text-white'
                    : isPast
                      ? 'bg-slate-700 text-slate-400'
                      : 'bg-slate-800 text-slate-500'
                }`}
              >
                {section.name}
                <span className="ml-1 opacity-60">{section.bars}b</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main display */}
      <div className="flex-1 flex flex-col items-center justify-center px-4">
        {finished ? (
          <div className="text-center">
            <div className="text-6xl mb-4">✓</div>
            <p className="text-xl text-slate-400">Song finished</p>
          </div>
        ) : beatInfo ? (
          <>
            {/* Section name */}
            <div className="text-slate-400 text-sm font-medium mb-1">
              {beatInfo.sectionName}
            </div>

            {/* Bar counter */}
            <div className="text-slate-300 text-lg mb-6">
              Bar {beatInfo.bar} / {beatInfo.totalBars}
            </div>

            {/* Beat dots */}
            <div
              className={`flex mb-8 ${dotGap}`}
              key={`dots-${beatInfo.sectionIndex}-${beatInfo.bar}`}
            >
              {Array.from({ length: beatsPerBar }).map((_, i) => {
                const isCurrentBeat = beatInfo.beat === i + 1;
                const isCueBeat = !!beatInfo.cueWord && isCurrentBeat;
                return (
                  <div
                    key={i}
                    className={`${dotSize} ${
                      // Extra space before each group start shows 2+2+3 etc.
                      i > 0 && accents.includes(i) && accents.length > 1 ? groupGap : ''
                    } rounded-full flex items-center justify-center font-bold transition-all duration-75 ${
                      isCurrentBeat
                        ? isCueBeat
                          ? 'bg-amber-500 text-black scale-125'
                          : 'bg-green-500 text-black scale-125'
                        : i + 1 < beatInfo.beat
                          ? 'bg-slate-600 text-slate-300'
                          : 'bg-slate-800 text-slate-500'
                    }`}
                    style={isCurrentBeat ? { animation: 'none' } : undefined}
                  >
                    {i + 1}
                  </div>
                );
              })}
            </div>

            {/* Cue display */}
            <div className="h-16 flex items-center justify-center">
              {beatInfo.cueWord && (
                <div
                  key={beatKey}
                  className="beat-pulse text-4xl font-black text-amber-400 tracking-wider uppercase"
                >
                  {beatInfo.cueWord}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="text-center">
            <div className="font-display text-8xl font-semibold tabular-nums text-slate-500 mb-2">
              {song.bpm}
            </div>
            <div className="text-slate-500 text-lg">BPM</div>
            <p className="text-slate-600 text-sm mt-4">Tap play to start</p>
          </div>
        )}
      </div>

      {/* Play button */}
      <div className="px-4 pb-8 pt-4">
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
        <button
          onClick={togglePlay}
          className={`w-full py-5 rounded-2xl text-xl font-bold transition-colors ${
            playing
              ? 'bg-red-600 hover:bg-red-700 active:bg-red-800 text-white'
              : 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white'
          }`}
        >
          {playing ? '■  Stop' : '▶  Play'}
        </button>
      </div>
    </div>
  );
}
