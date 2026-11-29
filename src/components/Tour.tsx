import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { reportWarning } from '../report';
import { TOUR_STEPS, cardTop } from '../tour';

/** Space between the highlighted element and its outline. */
const PAD = 8;
const MISSING_AFTER_MS = 1500;

interface Layout {
  hole: { top: number; left: number; width: number; height: number } | null;
  cardTop: number;
}

const find = (target: string) =>
  document.querySelector<HTMLElement>(`[data-tour="${target}"]`);

/**
 * A short tour over the real screens: each step highlights an element found
 * by its `data-tour` attribute. Everything else is blocked meanwhile, so the
 * user can't get lost. On "tap" steps the element itself can be tapped.
 */
export default function Tour({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;

  const next = useCallback(() => {
    if (last) onDone();
    else setIndex(index + 1);
  }, [index, last, onDone]);

  // Gives `.tour-scroll` areas extra space at the end (see index.css).
  useEffect(() => {
    document.documentElement.dataset.touring = '';
    return () => {
      delete document.documentElement.dataset.touring;
    };
  }, []);

  // Follow the element every frame: it appears after a screen change, and
  // moves when the page scrolls, the phone turns or the keyboard opens.
  useEffect(() => {
    const started = performance.now();
    let element: HTMLElement | null = null;
    let reported = false;
    let previous = '';

    let raf = requestAnimationFrame(function follow(now) {
      raf = requestAnimationFrame(follow);

      const found = find(step.target);
      if (found !== element) {
        if (step.tap) {
          element?.removeEventListener('click', next);
          found?.addEventListener('click', next);
        }
        found?.scrollIntoView({ block: 'start' });
        element = found;
      }
      if (!found) {
        // Screens can take a moment to change; keep the old spot until then.
        if (now - started < MISSING_AFTER_MS) return;
        if (!reported) {
          reported = true;
          reportWarning('Tour element not found', 'tour.target-missing', {
            target: step.target,
          });
        }
      }

      const rect = found?.getBoundingClientRect();
      const hole = rect
        ? {
            top: rect.top - PAD,
            left: rect.left - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
          }
        : null;
      // The body's padding is the safe area (see index.css).
      const body = getComputedStyle(document.body);
      const top = cardTop(hole, card.current?.offsetHeight ?? 0, {
        height: window.innerHeight,
        safeTop: parseFloat(body.paddingTop) || 0,
        safeBottom: parseFloat(body.paddingBottom) || 0,
      });

      const layout: Layout = { hole, cardTop: top };
      const key = JSON.stringify(layout);
      if (key === previous) return;
      previous = key;
      setLayout(layout);
    });

    return () => {
      cancelAnimationFrame(raf);
      element?.removeEventListener('click', next);
    };
  }, [step, next]);

  useEffect(() => {
    button.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, onDone]);

  const handleNext = () => {
    const element = step.tap ? find(step.target) : null;
    // Its click listener then moves the tour on.
    if (element) element.click();
    else next();
  };

  const hole = layout?.hole;

  return createPortal(
    // Lets taps through to the highlighted element; only the blockers and the
    // card catch them.
    <div className="fixed inset-0 z-50 overflow-hidden pointer-events-none">
      {hole ? (
        <>
          <div
            className={`tour-spotlight absolute ${step.tap ? 'tour-tap' : ''}`}
            style={hole}
          />
          {step.tap ? (
            // Four blockers around the element leave only it tappable.
            <>
              <Blocker style={{ top: 0, left: 0, right: 0, height: Math.max(0, hole.top) }} />
              <Blocker style={{ top: hole.top + hole.height, left: 0, right: 0, bottom: 0 }} />
              <Blocker
                style={{ top: hole.top, left: 0, width: Math.max(0, hole.left), height: hole.height }}
              />
              <Blocker
                style={{ top: hole.top, left: hole.left + hole.width, right: 0, height: hole.height }}
              />
            </>
          ) : (
            <Blocker style={{ inset: 0 }} />
          )}
        </>
      ) : (
        <Blocker style={{ inset: 0, background: 'rgb(2 6 23 / 0.8)' }} />
      )}

      <div
        ref={card}
        role="dialog"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        className="tour-card pointer-events-auto absolute inset-x-4 mx-auto max-w-sm bg-slate-800 border border-slate-600 rounded-2xl p-4"
        // Hidden until measured, so it doesn't jump into place.
        style={{ top: layout?.cardTop ?? 0, visibility: layout ? 'visible' : 'hidden' }}
      >
        <h2 id="tour-title" className="font-display text-xl font-semibold text-slate-50">
          {step.title}
        </h2>
        <p id="tour-text" className="text-sm text-slate-300 mt-1 leading-snug">
          {step.text}
        </p>
        {step.cueExample && <CueExample />}

        <div className="flex items-center justify-between mt-4">
          <button
            onClick={onDone}
            className={`text-sm text-slate-400 active:text-white py-2 pr-3 ${last ? 'invisible' : ''}`}
          >
            Skip tour
          </button>
          <div
            className="flex gap-1.5"
            role="img"
            aria-label={`Step ${index + 1} of ${TOUR_STEPS.length}`}
          >
            {TOUR_STEPS.map((s, i) => (
              <span
                key={s.target}
                className={`w-2 h-2 rounded-full ${
                  i === index ? 'bg-amber-400' : i < index ? 'bg-slate-400' : 'bg-slate-600'
                }`}
              />
            ))}
          </div>
          <button
            ref={button}
            onClick={handleNext}
            className="px-5 py-2 rounded-xl bg-indigo-600 active:bg-indigo-800 text-white font-semibold focus:outline-none"
          >
            {last ? 'Got it' : 'Next'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function Blocker({ style }: { style: React.CSSProperties }) {
  return <div className="absolute pointer-events-auto touch-none" style={style} />;
}

/** The last bar of a verse, counting into the chorus. */
function CueExample() {
  return (
    <div
      className="flex items-end gap-1 mt-3 text-xs font-semibold"
      role="img"
      aria-label="Example: the last bar of the verse says chorus, 2, 3, 4. Then the chorus starts."
    >
      <div className="flex-1">
        <div className="text-[10px] font-normal text-slate-400 mb-1">Verse, last bar</div>
        <div className="flex gap-1">
          {['chorus', '2', '3', '4'].map((word, i) => (
            <span
              key={word}
              className={`${i === 0 ? 'flex-[2]' : 'flex-1'} text-center py-1.5 rounded-md bg-amber-500/20 text-amber-300`}
            >
              {word}
            </span>
          ))}
        </div>
      </div>
      <span className="py-1.5 text-slate-500">→</span>
      <span className="px-3 py-1.5 rounded-md bg-indigo-600 text-white">Chorus</span>
    </div>
  );
}
