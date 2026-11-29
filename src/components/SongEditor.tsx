import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Song, Section, TimeSignature, CueConfig } from '../types';
import {
  getBeatsPerBar,
  generateId,
  defaultCueWords,
  SILENT_CUE,
} from '../types';
import { SECTION_NAMES, CUE_WORDS } from '../cueAudio';
import { discardWarning, findProblems, problemMessage } from '../songForm';
import BpmControl from './BpmControl';
import TimeSignaturePicker from './TimeSignaturePicker';

interface Props {
  song?: Song;
  onSave: (song: Song) => void;
  onCancel: () => void;
}

const FIELD =
  'w-full bg-slate-800 border rounded-lg px-3 py-2 text-white focus:outline-none';
const inputClass = `${FIELD} border-slate-600 focus:border-indigo-500`;
const invalidClass = `${FIELD} border-red-500 focus:border-red-400`;

function FieldError({ id, text }: { id: string; text: string }) {
  return (
    <p id={id} className="text-xs text-red-400 mt-1">
      {text}
    </p>
  );
}

function emptySection(): Section {
  return { name: '', bars: 4 };
}

export default function SongEditor({ song, onSave, onCancel }: Props) {
  const [name, setName] = useState(song?.name ?? '');
  const [bpm, setBpm] = useState(song?.bpm ?? 120);
  const [ts, setTs] = useState<TimeSignature>(song?.timeSignature ?? '4/4');
  const [sections, setSections] = useState<Section[]>(
    song?.sections ?? [emptySection()]
  );
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [reversedOrder, setReversedOrder] = useState(false);
  /** Problems are shown once Save has been tried, then update while typing. */
  const [triedSaving, setTriedSaving] = useState(false);
  const form = useRef<HTMLDivElement>(null);

  const draft = { name, bpm, timeSignature: ts, sections };
  /** The form as it was opened, to know if Cancel would lose anything. */
  const [opened] = useState(draft);

  const problems = findProblems(name, sections);
  const message = triedSaving ? problemMessage(problems) : null;
  const showSongName = triedSaving && problems.songName;

  const toggleCollapse = (idx: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const collapseAll = () => {
    setCollapsed(new Set(sections.map((_, i) => i)));
  };

  const expandAll = () => {
    setCollapsed(new Set());
  };

  const updateSection = (idx: number, patch: Partial<Section>) => {
    setSections((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, ...patch } : s))
    );
  };

  // Cue words are per beat, so a new meter needs new counts. Keep each
  // section's chosen voice word; rebuild the counts for the new bar length.
  const changeTimeSignature = (next: TimeSignature) => {
    if (next === ts) return;
    setTs(next);
    setSections((prev) =>
      prev.map((s) => {
        if (!s.cue) return s;
        const voice =
          s.cue.words[0] && s.cue.words[0] !== SILENT_CUE
            ? s.cue.words[0]
            : 'verse';
        return { ...s, cue: { ...s.cue, words: defaultCueWords(next, voice) } };
      })
    );
  };

  const toggleCue = (idx: number) => {
    const s = sections[idx];
    if (s.cue) {
      updateSection(idx, { cue: undefined });
    } else {
      updateSection(idx, {
        cue: {
          bar: s.bars,
          words: defaultCueWords(ts),
        },
      });
    }
  };

  const updateCue = (sectionIdx: number, patch: Partial<CueConfig>) => {
    const s = sections[sectionIdx];
    if (!s.cue) return;
    updateSection(sectionIdx, { cue: { ...s.cue, ...patch } });
  };

  const updateCueWord = (sectionIdx: number, wordIdx: number, word: string) => {
    const s = sections[sectionIdx];
    if (!s.cue) return;
    const words = [...s.cue.words];
    words[wordIdx] = word;
    updateCue(sectionIdx, { words });
  };

  const addCueBeat = (sectionIdx: number) => {
    const s = sections[sectionIdx];
    if (!s.cue) return;
    if (s.cue.words.length >= getBeatsPerBar(ts)) return;
    const next = s.cue.words.length + 1;
    const words = [...s.cue.words, next <= 6 ? String(next) : SILENT_CUE];
    updateCue(sectionIdx, { words });
  };

  const removeCueBeat = (sectionIdx: number) => {
    const s = sections[sectionIdx];
    if (!s.cue || s.cue.words.length <= 1) return;
    const words = s.cue.words.slice(0, -1);
    updateCue(sectionIdx, { words });
  };

  const addSection = () => {
    setSections([...sections, emptySection()]);
  };

  const removeSection = (idx: number) => {
    if (sections.length <= 1) return;
    setSections(sections.filter((_, i) => i !== idx));
    setCollapsed((prev) => {
      const next = new Set<number>();
      prev.forEach((v) => {
        if (v < idx) next.add(v);
        else if (v > idx) next.add(v - 1);
      });
      return next;
    });
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    [next[idx], next[target]] = [next[target], next[idx]];
    setSections(next);
    setCollapsed((prev) => {
      const updated = new Set<number>();
      prev.forEach((v) => {
        if (v === idx) updated.add(target);
        else if (v === target) updated.add(idx);
        else updated.add(v);
      });
      return updated;
    });
  };

  const handleCancel = () => {
    const warning = discardWarning(opened, draft, !song);
    if (warning && !confirm(warning)) return;
    onCancel();
  };

  const handleSave = () => {
    if (problemMessage(problems)) {
      // Updates the screen right away: phones only open the keyboard if the
      // field gets focus during the tap itself.
      flushSync(() => {
        setTriedSaving(true);
        setCollapsed((prev) => {
          const next = new Set(prev);
          for (const i of [...problems.sectionNames, ...problems.sectionBars]) {
            next.delete(i);
          }
          return next;
        });
      });
      const area = form.current;
      const first = area?.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (area && first) {
        // Not scrollIntoView(): with the keyboard open, iOS would also push
        // the whole page up, under the status bar. Near the top, the field
        // stays clear of the keyboard.
        area.scrollTop +=
          first.getBoundingClientRect().top - area.getBoundingClientRect().top - 72;
        first.focus({ preventScroll: true });
      }
      return;
    }

    const finalSections = sections.map((s) => {
      if (s.cue) {
        const words = [...s.cue.words];
        if (words.length === 0) words.push('Next');
        return { ...s, cue: { ...s.cue, words } };
      }
      return s;
    });

    onSave({
      id: song?.id ?? generateId(),
      name: name.trim(),
      bpm,
      timeSignature: ts,
      sections: finalSections,
    });
  };

  const displayOrder = reversedOrder
    ? sections.map((s, i) => ({ section: s, originalIdx: i })).reverse()
    : sections.map((s, i) => ({ section: s, originalIdx: i }));

  const allCollapsed = collapsed.size === sections.length;

  return (
    <div className="flex flex-col h-full bg-slate-900 relative">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700">
        <button onClick={handleCancel} className="text-slate-400 hover:text-white">
          Cancel
        </button>
        <h1 className="text-lg font-bold">
          {song ? 'Edit song' : 'New song'}
        </h1>
        <button
          onClick={handleSave}
          className="text-indigo-400 hover:text-indigo-300 font-semibold"
        >
          Save
        </button>
      </div>

      {message && (
        <p
          role="alert"
          className="px-4 py-2.5 text-sm bg-red-950/60 border-b border-red-800 text-red-200"
        >
          {message}
        </p>
      )}

      {/* Form */}
      <div
        ref={form}
        // After a failed save there's room to scroll even the last field above
        // the keyboard. It stays, so nothing jumps when the last problem is
        // fixed while typing.
        className={`tour-scroll flex-1 overflow-y-auto px-4 pt-4 space-y-5 ${
          triedSaving ? 'pb-[70vh]' : 'pb-24'
        }`}
      >
        {/* Song basics */}
        <div data-tour="song-info" className="space-y-5 scroll-mt-4">
          <div>
            <label htmlFor="song-name" className="block text-sm text-slate-400 mb-1">
              Song name
            </label>
            <input
              id="song-name"
              className={showSongName ? invalidClass : inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Song title"
              aria-invalid={showSongName}
              aria-describedby={showSongName ? 'song-name-error' : undefined}
            />
            {showSongName && (
              <FieldError id="song-name-error" text="Give your song a name" />
            )}
          </div>

          <div>
            <label className="block text-sm text-slate-400 mb-1">Tempo</label>
            <BpmControl
              value={bpm}
              onChange={setBpm}
              unitHint={ts.endsWith('/8') ? 'eighth notes' : undefined}
            />
          </div>
        </div>

        <div data-tour="time-signature" className="scroll-mt-4">
          <label className="block text-sm text-slate-400 mb-1">
            Time signature
          </label>
          <TimeSignaturePicker value={ts} onChange={changeTimeSignature} />
        </div>

        {/* Sections header with controls */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wide">
              Sections ({sections.length})
            </h2>
            <div className="flex items-center gap-3">
              <button
                onClick={() => setReversedOrder(!reversedOrder)}
                className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
                title="Reverse display order"
              >
                {reversedOrder ? '↑ Normal' : '↓ Reverse'}
              </button>
              <button
                onClick={allCollapsed ? expandAll : collapseAll}
                className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
              >
                {allCollapsed ? 'Expand all' : 'Collapse all'}
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {displayOrder.map(({ section, originalIdx: idx }) => {
              const isCollapsed = collapsed.has(idx);
              const badName = triedSaving && problems.sectionNames.includes(idx);
              const badBars = triedSaving && problems.sectionBars.includes(idx);
              const nameId = `section-${idx}-name`;
              const barsId = `section-${idx}-bars`;

              return (
                <div
                  key={idx}
                  className={`bg-slate-800 rounded-xl border overflow-hidden ${
                    badName || badBars ? 'border-red-500/60' : 'border-slate-700'
                  }`}
                >
                  {/* Collapsible header — always visible */}
                  <button
                    onClick={() => toggleCollapse(idx)}
                    className="w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-slate-750 transition-colors"
                  >
                    <span
                      className={`text-slate-500 text-xs transition-transform duration-200 ${
                        isCollapsed ? '' : 'rotate-90'
                      }`}
                    >
                      ▶
                    </span>
                    <span className="text-slate-500 text-xs font-mono">
                      #{idx + 1}
                    </span>
                    <span className="font-medium text-sm truncate flex-1">
                      {section.name || 'Untitled'}
                    </span>
                    <span className="text-slate-500 text-xs">
                      {section.bars}b
                    </span>
                    {section.cue && (
                      <span className="text-amber-500 text-xs">CUE</span>
                    )}
                  </button>

                  {/* Expandable body */}
                  {!isCollapsed && (
                    <div className="px-4 pb-4 pt-1 border-t border-slate-700/50">
                      {/* Actions row */}
                      <div className="flex gap-1 justify-end mb-3">
                        <button
                          onClick={() => moveSection(idx, -1)}
                          disabled={idx === 0}
                          className="text-slate-500 hover:text-white disabled:opacity-30 text-sm px-2 py-1"
                        >
                          ↑
                        </button>
                        <button
                          onClick={() => moveSection(idx, 1)}
                          disabled={idx === sections.length - 1}
                          className="text-slate-500 hover:text-white disabled:opacity-30 text-sm px-2 py-1"
                        >
                          ↓
                        </button>
                        <button
                          onClick={() => removeSection(idx)}
                          disabled={sections.length <= 1}
                          className="text-red-400 hover:text-red-300 disabled:opacity-30 text-sm px-2 py-1"
                        >
                          ✕ Remove
                        </button>
                      </div>

                      {/* Section fields */}
                      <div
                        data-tour={idx === 0 ? 'section' : undefined}
                        className="flex gap-3 mb-3 scroll-mt-28"
                      >
                        <div className="flex-1">
                          <label
                            htmlFor={nameId}
                            className="block text-xs text-slate-500 mb-1"
                          >
                            Name
                          </label>
                          <input
                            id={nameId}
                            className={badName ? invalidClass : inputClass}
                            aria-invalid={badName}
                            aria-describedby={badName ? `${nameId}-error` : undefined}
                            value={section.name}
                            onChange={(e) =>
                              updateSection(idx, { name: e.target.value })
                            }
                            placeholder="e.g. Verse 1"
                          />
                          {badName && (
                            <FieldError
                              id={`${nameId}-error`}
                              text="Give this section a name"
                            />
                          )}
                        </div>
                        <div className="w-20">
                          <label
                            htmlFor={barsId}
                            className="block text-xs text-slate-500 mb-1"
                          >
                            Bars
                          </label>
                          <input
                            id={barsId}
                            type="number"
                            className={badBars ? invalidClass : inputClass}
                            aria-invalid={badBars}
                            aria-describedby={badBars ? `${barsId}-error` : undefined}
                            value={section.bars}
                            min={1}
                            max={99}
                            onChange={(e) =>
                              updateSection(idx, {
                                bars: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                          />
                          {badBars && (
                            <FieldError id={`${barsId}-error`} text="At least 1" />
                          )}
                        </div>
                      </div>

                      {/* Cue toggle */}
                      <div>
                        <button
                          data-tour={idx === 0 ? 'add-cue' : undefined}
                          onClick={() => toggleCue(idx)}
                          className={`scroll-mt-28 text-sm px-3 py-1.5 rounded-lg font-medium border transition-colors ${
                            section.cue
                              ? 'bg-amber-600/20 text-amber-400 border-amber-600/30'
                              : 'bg-indigo-600 text-white border-indigo-500 hover:bg-indigo-700 active:bg-indigo-800'
                          }`}
                        >
                          {section.cue ? 'Cue on' : '+ Add cue'}
                        </button>
                      </div>

                      {/* Cue config */}
                      {section.cue && (
                        <div
                          data-tour={idx === 0 ? 'cue-settings' : undefined}
                          className="mt-3 pl-3 border-l-2 border-amber-600/30 scroll-mt-4"
                        >
                          <div className="mb-2">
                            <label className="block text-xs text-slate-500 mb-1">
                              Play cue on bar #
                            </label>
                            <input
                              type="number"
                              className={`${inputClass} w-20`}
                              value={section.cue.bar}
                              min={1}
                              max={section.bars}
                              onChange={(e) =>
                                updateCue(idx, {
                                  bar: Math.min(
                                    section.bars,
                                    Math.max(1, Number(e.target.value) || 1)
                                  ),
                                })
                              }
                            />
                          </div>

                          <div className="flex items-center justify-between mb-1">
                            <label className="block text-xs text-slate-500">
                              Voice cue + beat counts
                            </label>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => removeCueBeat(idx)}
                                disabled={section.cue!.words.length <= 1}
                                className="w-7 h-7 rounded-md bg-slate-700 text-slate-400 hover:text-white hover:bg-slate-600 disabled:opacity-30 text-sm font-bold flex items-center justify-center"
                              >
                                −
                              </button>
                              <span className="text-xs text-slate-500 w-16 text-center">
                                {section.cue!.words.length - 1} beats
                              </span>
                              <button
                                onClick={() => addCueBeat(idx)}
                                className="w-7 h-7 rounded-md bg-slate-700 text-slate-400 hover:text-white hover:bg-slate-600 text-sm font-bold flex items-center justify-center"
                              >
                                +
                              </button>
                            </div>
                          </div>
                          <div className="flex gap-2 flex-wrap items-end">
                            <div>
                              <span className="block text-[10px] text-amber-500/70 mb-0.5 text-center">Voice</span>
                              <select
                                className={`${inputClass} w-28 text-center text-sm border-amber-600/40`}
                                value={section.cue!.words[0] ?? 'verse'}
                                onChange={(e) =>
                                  updateCueWord(idx, 0, e.target.value)
                                }
                              >
                                {SECTION_NAMES.map((w) => (
                                  <option key={w} value={w}>
                                    {w}
                                  </option>
                                ))}
                              </select>
                            </div>
                            {section.cue!.words.slice(1).map((word, bi) => (
                              <div key={bi}>
                                <span className="block text-[10px] text-slate-600 mb-0.5 text-center">Beat {bi + 2}</span>
                                <select
                                  className={`${inputClass} w-16 text-center text-sm`}
                                  value={word}
                                  onChange={(e) =>
                                    updateCueWord(idx, bi + 1, e.target.value)
                                  }
                                >
                                  <option value={SILENT_CUE}>—</option>
                                  {CUE_WORDS.map((w) => (
                                    <option key={w} value={w}>
                                      {w}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Floating Add Section button */}
      <button
        onClick={addSection}
        className="fixed fab-safe w-14 h-14 rounded-full bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white text-3xl font-light shadow-lg shadow-indigo-900/50 flex items-center justify-center transition-colors z-10"
        title="Add Section"
      >
        +
      </button>
    </div>
  );
}
