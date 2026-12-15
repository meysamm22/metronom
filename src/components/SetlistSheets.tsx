import { useState } from 'react';
import type { Setlist, Song } from '../types';
import { songsOf, withSong, withoutSong } from '../setlists';
import Sheet from './Sheet';

const CheckIcon = ({ on }: { on: boolean }) => (
  <span
    className={`w-6 h-6 flex-shrink-0 rounded-full border-2 flex items-center justify-center ${
      on ? 'bg-indigo-500 border-indigo-500' : 'border-slate-500'
    }`}
    aria-hidden
  >
    {on && (
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    )}
  </span>
);

const doneButton = (onClick: () => void) => (
  <button
    onClick={onClick}
    className="w-full py-3.5 rounded-2xl bg-indigo-600 active:bg-indigo-800 text-white font-bold"
  >
    Done
  </button>
);

/** Name a new setlist, or rename one. */
export function NameSheet(props: {
  title: string;
  initial?: string;
  action: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(props.initial ?? '');
  const ok = name.trim().length > 0;
  const save = () => ok && props.onSave(name.trim());
  return (
    <Sheet
      title={props.title}
      onClose={props.onClose}
      footer={
        <button
          onClick={save}
          disabled={!ok}
          className="w-full py-3.5 rounded-2xl bg-indigo-600 active:bg-indigo-800 disabled:opacity-40 text-white font-bold"
        >
          {props.action}
        </button>
      }
    >
      <label htmlFor="setlist-name" className="block text-sm text-slate-400 mb-1">
        Name
      </label>
      <input
        id="setlist-name"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && save()}
        placeholder="e.g. Friday gig"
        maxLength={60}
        className="w-full bg-slate-900 border border-slate-600 focus:border-indigo-500 rounded-lg px-3 py-3 text-white focus:outline-none"
      />
    </Sheet>
  );
}

/** Pick which library songs are in a setlist. */
export function AddSongsSheet(props: {
  setlist: Setlist;
  songs: Song[];
  onChange: (setlist: Setlist) => void;
  onClose: () => void;
}) {
  const { setlist, songs } = props;
  const inSet = new Set(setlist.songIds);
  return (
    <Sheet title={`Songs in ${setlist.name}`} onClose={props.onClose} footer={doneButton(props.onClose)}>
      <p className="text-xs text-slate-400 mb-3">
        Tap songs in the order you play them: each one is added at the end.
      </p>
      {songs.length === 0 ? (
        <p className="text-sm text-slate-400 py-6 text-center">Your library is empty. Add a song first.</p>
      ) : (
        <ul className="space-y-1.5">
          {songs.map((song) => {
            const on = inSet.has(song.id);
            const place = setlist.songIds.indexOf(song.id) + 1;
            return (
              <li key={song.id}>
                <button
                  onClick={() => props.onChange(on ? withoutSong(setlist, song.id) : withSong(setlist, song.id))}
                  aria-pressed={on}
                  className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left border ${
                    on ? 'bg-indigo-600/15 border-indigo-500/60' : 'bg-slate-900/50 border-slate-700'
                  }`}
                >
                  <CheckIcon on={on} />
                  <span className="flex-1 min-w-0 font-semibold truncate">{song.name}</span>
                  {on && <span className="text-xs text-indigo-300 tabular-nums">#{place}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}

/** Pick which setlists a song is in. */
export function SongSetlistsSheet(props: {
  song: Song;
  setlists: Setlist[];
  onChange: (setlist: Setlist) => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const { song, setlists } = props;
  return (
    <Sheet title={`Add “${song.name}” to…`} onClose={props.onClose} footer={doneButton(props.onClose)}>
      <ul className="space-y-1.5">
        {setlists.map((setlist) => {
          const on = setlist.songIds.includes(song.id);
          return (
            <li key={setlist.id}>
              <button
                onClick={() => props.onChange(on ? withoutSong(setlist, song.id) : withSong(setlist, song.id))}
                aria-pressed={on}
                className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left border ${
                  on ? 'bg-indigo-600/15 border-indigo-500/60' : 'bg-slate-900/50 border-slate-700'
                }`}
              >
                <CheckIcon on={on} />
                <span className="flex-1 min-w-0 font-semibold truncate">{setlist.name}</span>
                <span className="text-xs text-slate-400 tabular-nums">{setlist.songIds.length}</span>
              </button>
            </li>
          );
        })}
        <li>
          <button
            onClick={props.onNew}
            className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left border border-dashed border-slate-600 text-indigo-300 font-semibold active:bg-slate-700/50"
          >
            <span className="w-6 text-center text-xl leading-none" aria-hidden>+</span>
            New setlist
          </button>
        </li>
      </ul>
    </Sheet>
  );
}

/** Rename or delete a setlist. */
export function SetlistMenuSheet(props: {
  setlist: Setlist;
  songs: Song[];
  onRename: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const count = songsOf(props.setlist, props.songs).length;
  const row = 'w-full text-left px-4 py-3.5 rounded-xl bg-slate-900/50 border border-slate-700 font-semibold';
  return (
    <Sheet title={props.setlist.name} onClose={props.onClose}>
      <div className="space-y-2">
        <button onClick={props.onRename} className={`${row} text-slate-100 active:bg-slate-700/50`}>
          Rename
        </button>
        <button
          onClick={() => {
            if (
              confirm(
                `Delete the setlist “${props.setlist.name}”? Its ${count} song${count === 1 ? '' : 's'} stay in All songs.`
              )
            ) {
              props.onDelete();
            }
          }}
          className={`${row} text-red-400 active:bg-red-950/40`}
        >
          Delete setlist
        </button>
      </div>
    </Sheet>
  );
}
