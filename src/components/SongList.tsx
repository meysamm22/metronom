import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {
  restrictToParentElement,
  restrictToVerticalAxis,
} from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { useState } from 'react';
import type { Setlist, Song } from '../types';
import { formatDuration, songMeterLabel, songSeconds, songTempoLabel } from '../playback';
import { setlistSummary, songsOf, withoutSong } from '../setlists';
import { SegnoMark, Wordmark, TAGLINE } from './Brand';
import { shareApp } from '../appFeedback';
import { AddSongsSheet, NameSheet, SetlistMenuSheet, SongSetlistsSheet } from './SetlistSheets';

// Inline SVG so icons render at exactly the same size on iOS and Android
// (the old ✎ glyph and 🗑 emoji came from different fonts).
const iconProps = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

const EditIcon = () => (
  <svg {...iconProps}>
    <path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3z" />
    <path d="M13.5 6.5l3 3" />
  </svg>
);

const TrashIcon = () => (
  <svg {...iconProps}>
    <path d="M4 7h16" />
    <path d="M10 11v6M14 11v6" />
    <path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12" />
    <path d="M9 7V4h6v3" />
  </svg>
);

const HelpIcon = () => (
  <svg {...iconProps}>
    <circle cx={12} cy={12} r={9} />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8" />
    <path d="M12 16.8v.1" />
  </svg>
);

const ListPlusIcon = () => (
  <svg {...iconProps}>
    <path d="M4 6h11M4 12h11M4 18h7" />
    <path d="M18 14v6M15 17h6" />
  </svg>
);

const MinusCircleIcon = () => (
  <svg {...iconProps}>
    <circle cx={12} cy={12} r={9} />
    <path d="M8 12h8" />
  </svg>
);

const MoreIcon = () => (
  <svg {...iconProps}>
    <circle cx={5} cy={12} r={1.2} fill="currentColor" />
    <circle cx={12} cy={12} r={1.2} fill="currentColor" />
    <circle cx={19} cy={12} r={1.2} fill="currentColor" />
  </svg>
);

const ShareIcon = () => (
  <svg {...iconProps} width={18} height={18}>
    <path d="M12 3v12M7.5 7.5L12 3l4.5 4.5" />
    <path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </svg>
);

/** Under the songs, where it's seen but never in the way. */
const ShareLink = () => (
  <div className="flex justify-center pt-5 pb-6">
    <button
      onClick={() => void shareApp()}
      className="flex items-center gap-2 px-4 py-2.5 rounded-full text-sm text-slate-500 active:text-indigo-300 active:bg-slate-800"
    >
      <ShareIcon />
      Share Segno Cue
    </button>
  </div>
);

const GripIcon = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    {[6, 12, 18].map((y) =>
      [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.6} />)
    )}
  </svg>
);

interface Props {
  /** The whole library, in its own order. */
  songs: Song[];
  setlists: Setlist[];
  /** The open setlist, or null for All songs. */
  active: Setlist | null;
  onActiveChange: (id: string | null) => void;
  loading: boolean;
  signedIn: boolean;
  /** `queue`: the list it was picked from, for next/previous in the player. */
  onSelect: (song: Song, queue: Song[]) => void;
  onEdit: (song: Song) => void;
  onDelete: (id: string) => void;
  onReorder: (songs: Song[]) => void;
  onSetlistChange: (setlist: Setlist) => void;
  onSetlistCreate: (name: string, songIds: string[]) => Setlist;
  onSetlistDelete: (id: string) => void;
  onNew: () => void;
  onLogout: () => void;
  onHelp: () => void;
}

type OpenSheet =
  | { kind: 'new'; songId?: string }
  | { kind: 'rename' }
  | { kind: 'add-songs' }
  | { kind: 'menu' }
  | { kind: 'song-setlists'; song: Song };

interface RowProps {
  song: Song;
  /** Its place in the open setlist; undefined in All songs. */
  place?: number;
  onSelect: (song: Song) => void;
  onEdit: (song: Song) => void;
  onDelete: (id: string) => void;
  onAddTo: (song: Song) => void;
  onRemove: (song: Song) => void;
}

function SongRow({ song, place, onSelect, onEdit, onDelete, onAddTo, onRemove }: RowProps) {
  const inSetlist = place !== undefined;
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: song.id });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
      }}
      className={`relative flex items-center pr-4 py-3 border-b border-slate-800 bg-slate-900 ${
        isDragging
          ? 'z-10 bg-slate-800 shadow-2xl shadow-black/60 rounded-xl border-transparent'
          : 'active:bg-slate-800'
      }`}
    >
      {/* Drag handle: only this starts a drag, so the list still scrolls. */}
      <button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        className={`self-stretch flex items-center pl-3 pr-2 touch-none cursor-grab ${
          isDragging ? 'text-indigo-400 cursor-grabbing' : 'text-slate-600'
        }`}
        aria-label={`Reorder ${song.name}`}
      >
        <GripIcon />
      </button>

      <button
        onClick={() => onSelect(song)}
        className="flex-1 text-left min-w-0"
      >
        <div className="font-semibold truncate">
          {inSetlist && <span className="text-slate-500 tabular-nums mr-2">{place}.</span>}
          {song.name}
        </div>
        <div className="text-sm text-slate-500 mt-0.5 truncate">
          {songTempoLabel(song)} · {songMeterLabel(song)} · {formatDuration(songSeconds(song))}
        </div>
      </button>

      <div className="flex gap-0.5 ml-2 flex-shrink-0">
        <button
          onClick={() => onEdit(song)}
          className="text-slate-500 hover:text-indigo-400 active:text-indigo-400 p-2"
          title="Edit"
          aria-label="Edit"
        >
          <EditIcon />
        </button>
        {inSetlist ? (
          // Only takes it out of the setlist; the song stays in All songs.
          <button
            onClick={() => onRemove(song)}
            className="text-slate-500 hover:text-amber-400 active:text-amber-400 p-2"
            title="Remove from setlist"
            aria-label={`Remove ${song.name} from this setlist`}
          >
            <MinusCircleIcon />
          </button>
        ) : (
          <>
            <button
              onClick={() => onAddTo(song)}
              className="text-slate-500 hover:text-indigo-400 active:text-indigo-400 p-2"
              title="Add to setlist"
              aria-label={`Add ${song.name} to a setlist`}
            >
              <ListPlusIcon />
            </button>
            <button
              onClick={() => {
                if (confirm(`Delete "${song.name}"?`)) onDelete(song.id);
              }}
              className="text-slate-500 hover:text-red-400 active:text-red-400 p-2"
              title="Delete"
              aria-label="Delete"
            >
              <TrashIcon />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function SongList({
  songs,
  setlists,
  active,
  onActiveChange,
  loading,
  signedIn,
  onSelect,
  onEdit,
  onDelete,
  onReorder,
  onSetlistChange,
  onSetlistCreate,
  onSetlistDelete,
  onNew,
  onLogout,
  onHelp,
}: Props) {
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const shown = active ? songsOf(active, songs) : songs;

  const sensors = useSensors(
    // A few px of movement before a drag starts, so taps on the handle
    // don't register as drags.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = ({ active: dragged, over }: DragEndEvent) => {
    if (!over || dragged.id === over.id) return;
    const from = shown.findIndex((s) => s.id === dragged.id);
    const to = shown.findIndex((s) => s.id === over.id);
    if (from < 0 || to < 0) return;
    const moved = arrayMove(shown, from, to);
    if (active) onSetlistChange({ ...active, songIds: moved.map((s) => s.id) });
    else onReorder(moved);
  };

  return (
    <div className="flex flex-col h-full bg-slate-900">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-4 border-b border-slate-700">
        <div>
          <h1>
            <Wordmark />
          </h1>
          <p className="text-sm text-slate-500 mt-1.5">{TAGLINE}</p>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            onClick={onHelp}
            className="text-slate-500 hover:text-slate-300 active:text-indigo-400 p-2"
            title="How it works"
            aria-label="How it works"
          >
            <HelpIcon />
          </button>
          <button
            onClick={onLogout}
            className="text-sm text-slate-500 hover:text-slate-300 transition-colors px-2 py-1.5 rounded-lg hover:bg-slate-800"
          >
            {signedIn ? 'Log out' : 'Log in'}
          </button>
        </div>
      </div>

      <SetlistBar
        setlists={setlists}
        songs={songs}
        active={active}
        onChoose={onActiveChange}
        onNew={() => setSheet({ kind: 'new' })}
        onAddSongs={() => setSheet({ kind: 'add-songs' })}
        onMenu={() => setSheet({ kind: 'menu' })}
      />

      {/* Song list */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        {loading ? (
          <div className="flex items-center justify-center h-full text-slate-500">
            Loading songs...
          </div>
        ) : active && shown.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-slate-500 px-8 text-center">
            <p className="text-slate-300 font-semibold mb-1">“{active.name}” is empty</p>
            <p className="text-sm mb-5">Add songs from your library, in the order you play them.</p>
            <button
              onClick={() => setSheet({ kind: 'add-songs' })}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 active:bg-indigo-800 text-white font-semibold"
            >
              + Add songs
            </button>
          </div>
        ) : songs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-slate-500 px-8">
            <SegnoMark className="w-16 h-16 mb-5 text-slate-700" />
            <p className="text-slate-300 font-semibold mb-1">
              Add your first song
            </p>
            <p className="text-center text-sm">
              Set the tempo, map out the sections, and let the cues guide you.
            </p>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis, restrictToParentElement]}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={shown.map((s) => s.id)}
              strategy={verticalListSortingStrategy}
            >
              <div>
                {shown.map((song, i) => (
                  <SongRow
                    key={song.id}
                    song={song}
                    place={active ? i + 1 : undefined}
                    onSelect={(s) => onSelect(s, shown)}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onAddTo={(s) =>
                      setSheet(setlists.length ? { kind: 'song-setlists', song: s } : { kind: 'new', songId: s.id })
                    }
                    onRemove={(s) => active && onSetlistChange(withoutSong(active, s.id))}
                  />
                ))}
              </div>
            </SortableContext>
            <ShareLink />
          </DndContext>
        )}
      </div>

      {/* New song button */}
      <div className="px-4 pb-8 pt-4 border-t border-slate-800">
        <button
          data-tour="new-song"
          onClick={onNew}
          className="w-full py-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-lg transition-colors"
        >
          + New song
        </button>
      </div>

      {sheet?.kind === 'new' && (
        <NameSheet
          title="New setlist"
          action="Create setlist"
          onClose={() => setSheet(null)}
          onSave={(name) => {
            const created = onSetlistCreate(name, sheet.songId ? [sheet.songId] : []);
            setSheet(null);
            // From a song's "Add to": stay in the library. Otherwise open it.
            if (!sheet.songId) onActiveChange(created.id);
          }}
        />
      )}
      {sheet?.kind === 'rename' && active && (
        <NameSheet
          title="Rename setlist"
          action="Save"
          initial={active.name}
          onClose={() => setSheet(null)}
          onSave={(name) => {
            onSetlistChange({ ...active, name });
            setSheet(null);
          }}
        />
      )}
      {sheet?.kind === 'add-songs' && active && (
        <AddSongsSheet
          setlist={active}
          songs={songs}
          onChange={onSetlistChange}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'menu' && active && (
        <SetlistMenuSheet
          setlist={active}
          songs={songs}
          onRename={() => setSheet({ kind: 'rename' })}
          onDelete={() => {
            setSheet(null);
            onSetlistDelete(active.id);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'song-setlists' && (
        <SongSetlistsSheet
          song={sheet.song}
          setlists={setlists}
          onChange={onSetlistChange}
          onNew={() => setSheet({ kind: 'new', songId: sheet.song.id })}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

/** All songs, each setlist, and a way to make a new one. */
function SetlistBar(props: {
  setlists: Setlist[];
  songs: Song[];
  active: Setlist | null;
  onChoose: (id: string | null) => void;
  onNew: () => void;
  onAddSongs: () => void;
  onMenu: () => void;
}) {
  const { setlists, songs, active } = props;
  const chip = (on: boolean) =>
    `flex-shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-semibold border transition-colors ${
      on
        ? 'bg-indigo-600 border-indigo-500 text-white'
        : 'bg-slate-800/70 border-slate-700 text-slate-300 active:bg-slate-700'
    }`;
  return (
    <div className="border-b border-slate-800">
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3" role="tablist" aria-label="Song lists">
        <button role="tab" aria-selected={!active} onClick={() => props.onChoose(null)} className={chip(!active)}>
          All songs
          <span className={`text-xs tabular-nums ${!active ? 'text-indigo-200' : 'text-slate-500'}`}>
            {songs.length}
          </span>
        </button>
        {setlists.map((setlist) => {
          const on = active?.id === setlist.id;
          return (
            <button
              key={setlist.id}
              role="tab"
              aria-selected={on}
              onClick={() => props.onChoose(setlist.id)}
              className={chip(on)}
            >
              <span className="max-w-[10rem] truncate">{setlist.name}</span>
              <span className={`text-xs tabular-nums ${on ? 'text-indigo-200' : 'text-slate-500'}`}>
                {songsOf(setlist, songs).length}
              </span>
            </button>
          );
        })}
        <button
          onClick={props.onNew}
          className="flex-shrink-0 px-3.5 py-2 rounded-full text-sm font-semibold border border-dashed border-slate-600 text-indigo-300 active:bg-slate-800"
        >
          + New setlist
        </button>
      </div>
      {active && (
        <div className="flex items-center gap-2 px-4 pb-3 -mt-1">
          <span className="text-sm text-slate-400 flex-1 min-w-0 truncate">
            {setlistSummary(songsOf(active, songs))}
          </span>
          <button
            onClick={props.onAddSongs}
            className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-sm font-semibold text-slate-200 active:bg-slate-700"
          >
            + Add songs
          </button>
          <button
            onClick={props.onMenu}
            className="p-1.5 rounded-lg text-slate-400 active:text-white active:bg-slate-800"
            aria-label={`Options for ${active.name}`}
          >
            <MoreIcon />
          </button>
        </div>
      )}
    </div>
  );
}
