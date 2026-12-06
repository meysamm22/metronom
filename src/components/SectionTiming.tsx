import { useState } from 'react';
import type { Section, TimeSignature } from '../types';
import { sectionBpm, sectionMeter, timingLabel } from '../playback';
import BpmControl from './BpmControl';
import TimeSignaturePicker from './TimeSignaturePicker';

/** null: use the song's again. */
export interface TimingChange {
  timeSignature?: TimeSignature | null;
  bpm?: number | null;
}

interface Props {
  id: string;
  section: Section;
  songBpm: number;
  songTimeSignature: TimeSignature;
  onChange: (change: TimingChange) => void;
}

/**
 * A section's tempo and time signature. Folded away as "Same as song" until
 * needed, since most sections never change them.
 */
export default function SectionTiming({ id, section, songBpm, songTimeSignature, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const song = { bpm: songBpm, timeSignature: songTimeSignature };
  const ts = sectionMeter(song, section);
  const bpm = sectionBpm(song, section);
  const own = section.timeSignature !== undefined || section.bpm !== undefined;
  // What the tempo would be without its own: same pulse as the song.
  const followed = sectionBpm(song, { ...section, bpm: undefined });
  const keepsPulse = Math.round(followed) !== songBpm;

  return (
    <div className="mt-3 rounded-lg border border-slate-700 bg-slate-900/40">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="w-full flex items-center gap-2 px-3 py-2.5 text-left"
      >
        <span className="text-sm text-slate-300 flex-1">Tempo & time signature</span>
        {own ? (
          <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-xs font-semibold tabular-nums">
            {timingLabel(bpm, ts)}
          </span>
        ) : (
          <span className="text-xs text-slate-500">Same as song</span>
        )}
        <span className={`text-slate-500 text-xs transition-transform ${open ? 'rotate-90' : ''}`}>
          ▶
        </span>
      </button>

      {open && (
        <div id={id} className="px-3 pb-3 pt-1 space-y-4 border-t border-slate-700/60">
          <Choice
            title="Time signature"
            own={section.timeSignature !== undefined}
            same={`Same as song: ${songTimeSignature}`}
            onSame={() => onChange({ timeSignature: null })}
            onOwn={() => onChange({ timeSignature: songTimeSignature })}
          >
            <TimeSignaturePicker value={ts} onChange={(t) => onChange({ timeSignature: t })} />
          </Choice>
          <Choice
            title="Tempo"
            own={section.bpm !== undefined}
            same={
              keepsPulse
                ? `Same pulse as the song: ${Math.round(followed)} BPM in ${ts}`
                : `Same as song: ${songBpm} BPM`
            }
            onSame={() => onChange({ bpm: null })}
            onOwn={() => onChange({ bpm: Math.round(followed) })}
          >
            <BpmControl
              value={Math.round(bpm)}
              onChange={(b) => onChange({ bpm: b })}
              unitHint={ts.endsWith('/8') ? 'eighth notes' : undefined}
            />
          </Choice>
        </div>
      )}
    </div>
  );
}

function Choice(props: {
  title: string;
  own: boolean;
  same: string;
  onSame: () => void;
  onOwn: () => void;
  children: React.ReactNode;
}) {
  const option = (on: boolean) =>
    `flex-1 py-2 text-sm font-semibold rounded-md transition-colors ${
      on ? 'bg-slate-600 text-white' : 'text-slate-400 active:text-white'
    }`;
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-slate-400">{props.title}</span>
      </div>
      <div className="flex p-1 rounded-lg bg-slate-800 border border-slate-700" role="group" aria-label={props.title}>
        <button className={option(!props.own)} aria-pressed={!props.own} onClick={props.onSame}>
          Same as song
        </button>
        <button className={option(props.own)} aria-pressed={props.own} onClick={props.onOwn}>
          Own
        </button>
      </div>
      <div className="mt-2">
        {props.own ? props.children : <p className="text-xs text-slate-500">{props.same}</p>}
      </div>
    </div>
  );
}
