import { useEffect, useRef } from 'react';
import {
  COUNT_IN,
  RING,
  ROAD,
  SCENERY,
  SIGNS,
  SKYLINE,
  ringState,
  roadFrame,
  type RingState,
  type Sign,
} from '../welcomeArt';
import { SegnoMark } from './Brand';

const START = 0.6;
/** Road units per second: a relaxed drive. */
const SPEED = 0.85;

const place = (s: Sign) => `translate(${s.x} ${s.y}) scale(${s.scale})`;

/**
 * A staff turned into a road: five lines winding to the horizon, bar lines
 * passing underneath, and notes as road signs for the sections. The segno
 * rises behind a skyline of sound bars. `moving` drives along it.
 */
export function RoadArt({ moving }: { moving: boolean }) {
  const surface = useRef<SVGPathElement>(null);
  const lines = useRef<SVGPathElement>(null);
  const bars = useRef<SVGPathElement>(null);
  const signs = useRef<(SVGGElement | null)[]>([]);
  const travel = useRef(START);

  // Drawn straight to the SVG: 60 React renders a second would be wasteful.
  useEffect(() => {
    if (!moving) return;
    let last = performance.now();
    let raf = requestAnimationFrame(function draw(now) {
      travel.current += (Math.min(now - last, 100) / 1000) * SPEED;
      last = now;
      const frame = roadFrame(travel.current);
      surface.current?.setAttribute('d', frame.surface);
      lines.current?.setAttribute('d', frame.lines);
      bars.current?.setAttribute('d', frame.bars);
      frame.signs.forEach((s, i) => {
        signs.current[i]?.setAttribute('transform', place(s));
        signs.current[i]?.setAttribute('opacity', s.opacity.toFixed(2));
      });
      raf = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(raf);
  }, [moving]);

  const first = roadFrame(START);
  const { width, height, horizon } = ROAD;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMin slice"
      className="road-art"
      role="img"
      aria-label="A music staff winding like a road towards the segno sign, past signs for intro, verse, chorus and bridge"
    >
      <defs>
        <radialGradient id="sun">
          <stop offset="0" stopColor="#fbbf24" stopOpacity="0.5" />
          <stop offset="0.45" stopColor="#f59e0b" stopOpacity="0.2" />
          <stop offset="1" stopColor="#f59e0b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="skyline" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a5b4fc" />
          <stop offset="1" stopColor="#4f46e5" stopOpacity="0.35" />
        </linearGradient>
        <linearGradient
          id="road"
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1={horizon}
          x2="0"
          y2={height}
        >
          <stop offset="0" stopColor="#6366f1" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#4338ca" stopOpacity="0.4" />
          <stop offset="1" stopColor="#312e81" stopOpacity="0.15" />
        </linearGradient>
        <linearGradient
          id="staff"
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1={horizon}
          x2="0"
          y2={height}
        >
          <stop offset="0" stopColor="#fbbf24" />
          <stop offset="0.35" stopColor="#e0e7ff" />
          <stop offset="1" stopColor="#c7d2fe" />
        </linearGradient>
        <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e1b4b" />
          <stop offset="0.75" stopColor="#0f172a" />
        </linearGradient>
      </defs>

      {/* The segno as the sun */}
      <ellipse cx={width / 2} cy={112} rx={190} ry={112} fill="url(#sun)" />
      <SegnoMark
        x={width / 2 - 62}
        y={50}
        width={124}
        height={124}
        className="text-amber-400"
      />

      {SKYLINE.map((b, i) => (
        <rect
          key={b.x}
          x={b.x - 2.6}
          y={horizon - b.height}
          width={5.2}
          height={b.height + 4}
          rx={2.6}
          fill="url(#skyline)"
          className="sound-bar"
          style={{
            animationDelay: `${-(i * 0.37) % 2}s`,
            animationPlayState: moving ? 'running' : 'paused',
          }}
        />
      ))}

      <rect
        x={-SCENERY}
        y={horizon}
        width={width + SCENERY * 2}
        height={height - horizon}
        fill="url(#ground)"
      />
      <path ref={surface} d={first.surface} fill="url(#road)" />
      <path ref={bars} d={first.bars} fill="#e0e7ff" fillOpacity={0.4} />
      <path ref={lines} d={first.lines} fill="url(#staff)" />

      {/* Notes as road signs: the head on the ground, the flag is the name. */}
      {first.signs.map((s, i) => (
        <g
          key={SIGNS[i]}
          ref={(el) => {
            signs.current[i] = el;
          }}
          transform={place(s)}
          opacity={s.opacity}
        >
          <ellipse rx={17} ry={12} transform="rotate(-18)" fill="#fbbf24" />
          <rect x={s.side > 0 ? 12.5 : -16.5} y={-118} width={4} height={114} fill="#fbbf24" />
          <rect
            x={s.side > 0 ? 12.5 : -116.5}
            y={-122}
            width={104}
            height={40}
            rx={9}
            fill="#fbbf24"
          />
          <text
            x={s.side * 64.5}
            y={-95}
            textAnchor="middle"
            fontSize={21}
            fontWeight={700}
            fill="#1e1b4b"
            style={{ fontFamily: 'var(--font-sans)' }}
          >
            {SIGNS[i]}
          </text>
        </g>
      ))}
    </svg>
  );
}

const BAR_LOOK: Record<RingState, { color: string; stretch: number }> = {
  waiting: { color: '#334155', stretch: 1 },
  counted: { color: '#b45309', stretch: 1.1 },
  now: { color: '#fbbf24', stretch: 2 },
  landed: { color: '#818cf8', stretch: 2.1 },
};

/**
 * A ring of sound bars that fills beat by beat as the voice counts in, then
 * bursts open when the next section lands.
 */
export function CountInArt({ beat }: { beat: number }) {
  const landed = beat >= COUNT_IN.length;
  // Each beat of the new section bounces; its first is the biggest.
  const bounce = landed ? (beat === COUNT_IN.length ? 1.35 : beat % 2 ? 0.85 : 1.05) : 1;

  return (
    <svg
      viewBox="-170 -170 340 340"
      className="w-full h-full"
      role="img"
      aria-label="A voice counts in: chorus, 2, 3, 4. Then the chorus starts."
    >
      <defs>
        <radialGradient id="glow">
          <stop offset="0.3" stopColor={landed ? '#6366f1' : '#f59e0b'} stopOpacity="0.4" />
          <stop offset="1" stopColor={landed ? '#6366f1' : '#f59e0b'} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r={168} fill="url(#glow)" />

      {RING.map((bar, i) => {
        const { color, stretch } = BAR_LOOK[ringState(i, beat)];
        // After landing, every third bar is amber, like confetti.
        const fill = landed && i % 3 === 0 ? '#fbbf24' : color;
        return (
          <g key={bar.angle} transform={`rotate(${bar.angle + 180 / RING.length}) translate(0 -96)`}>
            <rect
              className="ring-bar"
              x={-1.9}
              y={-bar.length}
              width={3.8}
              height={bar.length}
              rx={1.9}
              fill={fill}
              style={{ transform: `scaleY(${stretch * bounce})` }}
            />
          </g>
        );
      })}

      <text
        y={-34}
        textAnchor="middle"
        fontSize={13}
        fontWeight={600}
        letterSpacing={2}
        fill={landed ? '#a5b4fc' : '#fbbf24'}
        style={{ fontFamily: 'var(--font-sans)' }}
      >
        {landed ? 'YOU PLAY' : 'YOU HEAR'}
      </text>
      <text
        key={landed ? 'landed' : beat}
        className="beat-word"
        y={landed || beat === 0 ? 14 : 46}
        textAnchor="middle"
        fontSize={landed || beat === 0 ? 46 : 78}
        fontWeight={600}
        fontStyle={landed ? 'normal' : 'italic'}
        fill={landed ? '#f8fafc' : '#fcd34d'}
        style={{ fontFamily: 'var(--font-display)' }}
      >
        {landed ? 'Chorus' : COUNT_IN[beat]}
      </text>
    </svg>
  );
}
