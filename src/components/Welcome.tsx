import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioEngine } from '../audioEngine';
import { reportError } from '../report';
import { COUNT_IN, HEAR_IT_SONG, RING_BEATS } from '../welcomeArt';
import { CountInArt, RoadArt } from './WelcomeArt';
import { Wordmark } from './Brand';

const PAGES = 2;
const BEAT_MS = 60000 / HEAR_IT_SONG.bpm;

const reducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The two pages a new user sees once, before logging in. */
export default function Welcome({ onDone }: { onDone: () => void }) {
  const pages = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const [still] = useState(reducedMotion);
  const last = page === PAGES - 1;

  const goTo = (index: number) => {
    const el = pages.current;
    el?.scrollTo({
      left: index * el.clientWidth,
      behavior: still ? 'auto' : 'smooth',
    });
  };

  return (
    <div className="flex flex-col h-full bg-slate-900">
      <div className="flex items-center justify-between px-5 pt-3 pb-2">
        <Wordmark />
        <button
          onClick={onDone}
          className="text-sm text-slate-400 active:text-white px-3 py-2 -mr-3"
        >
          Skip
        </button>
      </div>

      {/* Swipe between pages; the browser does the snapping. */}
      <div
        ref={pages}
        onScroll={(e) => {
          const el = e.currentTarget;
          setPage(Math.round(el.scrollLeft / el.clientWidth));
        }}
        className="pages flex-1 min-h-0 flex overflow-x-auto overflow-y-hidden snap-x snap-mandatory"
      >
        <section className="w-full h-full flex-shrink-0 snap-center snap-always flex flex-col" inert={page !== 0}>
          <div className="road-space relative flex-1 min-h-0 overflow-hidden">
            <RoadArt moving={page === 0 && !still} />
            {/* The drawing is cropped to fit, so fade it out here. */}
            <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-slate-900 to-transparent" />
          </div>
          <PageText
            title="Every song is a road."
            text="Map it once, from intro to the last chorus. Segno Cue keeps your place, beat by beat."
          >
            <ul className="flex flex-wrap justify-center gap-1.5 text-[11px] text-indigo-200">
              {['Steady click', '9 time signatures', 'Works offline'].map((fact) => (
                <li
                  key={fact}
                  className="px-2.5 py-1.5 rounded-full bg-indigo-500/15 border border-indigo-400/25"
                >
                  {fact}
                </li>
              ))}
            </ul>
          </PageText>
        </section>

        <section className="w-full h-full flex-shrink-0 snap-center snap-always flex flex-col" inert={page !== 1}>
          <CountInPage active={page === 1} still={still} />
        </section>
      </div>

      <div className="px-5 pb-6 short:pb-4 pt-4 short:pt-3">
        <div className="flex justify-center gap-2 mb-4 short:mb-3" aria-hidden>
          {Array.from({ length: PAGES }, (_, i) => (
            <span
              key={i}
              className={`h-2 rounded-full transition-all ${
                i === page ? 'w-6 bg-amber-400' : 'w-2 bg-slate-700'
              }`}
            />
          ))}
        </div>
        <button
          onClick={() => (last ? onDone() : goTo(page + 1))}
          className="w-full py-4 short:py-3 rounded-2xl bg-indigo-600 active:bg-indigo-800 text-white font-bold text-lg"
        >
          {last ? 'Let’s play' : 'Next'}
        </button>
      </div>
    </div>
  );
}

function PageText(props: {
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <div className="px-6 pt-3 text-center max-w-md mx-auto">
      <h1 className="font-display text-3xl short:text-2xl font-semibold text-slate-50 leading-tight text-balance">
        {props.title}
      </h1>
      <p className="text-slate-400 short:text-sm mt-2 mb-4 short:mb-3 leading-snug text-balance">{props.text}</p>
      {props.children}
    </div>
  );
}

/**
 * The ring counts in silently by itself. "Hear it" plays the app's real click
 * and voice, and the ring then follows the engine's beats.
 */
function CountInPage({ active, still }: { active: boolean; still: boolean }) {
  const engine = useRef<AudioEngine | null>(null);
  /** Bumped on every tap and page change, so an old start can't do anything. */
  const attempt = useRef(0);
  const [beat, setBeat] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!active || playing || still) return;
    const id = setInterval(() => setBeat((b) => (b + 1) % RING_BEATS), BEAT_MS);
    return () => clearInterval(id);
  }, [active, playing, still]);

  const silence = useCallback(() => {
    attempt.current++;
    engine.current?.stop();
    setPlaying(false);
  }, []);

  // Silence when leaving the page.
  useEffect(() => (active ? silence : undefined), [active, silence]);

  const toggle = async () => {
    setFailed(false);
    if (playing) {
      silence();
      return;
    }
    const current = ++attempt.current;
    engine.current ??= new AudioEngine();

    const stopped = () => setPlaying(false);
    engine.current.setCallbacks(
      (b) => setBeat(b.sectionIndex * COUNT_IN.length + b.beat - 1),
      stopped,
      stopped
    );
    setPlaying(true);
    try {
      const missing = await engine.current.start(HEAR_IT_SONG);
      if (current === attempt.current && missing.length) setFailed(true);
    } catch (e) {
      reportError(e, 'welcome.hear-it');
      if (current !== attempt.current) return;
      engine.current.stop();
      setPlaying(false);
      setFailed(true);
    }
  };

  return (
    <>
      <div className="flex-1 min-h-0 px-4">
        <CountInArt beat={beat} />
      </div>
      <PageText
        title="Hear the turn before you take it."
        text="A voice calls the next section and counts you in, right on the click. Like sat-nav for your song."
      >
        <button
          onClick={toggle}
          className="px-6 py-2.5 rounded-full border border-amber-400/60 bg-amber-400/10 text-amber-300 font-semibold active:bg-amber-400/25"
        >
          {playing ? '■  Stop' : '▶  Hear it'}
        </button>
        <p role="status" className="text-xs text-amber-200/80 mt-1 h-4">
          {failed ? 'The sound couldn’t load. You can still continue.' : ''}
        </p>
      </PageText>
    </>
  );
}
