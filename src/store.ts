import type { Section, Setlist, Song } from './types';
import { supabase, isSupabaseConfigured } from './supabase';
import {
  isNetworkError,
  reportAuthError,
  reportError,
  reportWarning,
} from './report';

/**
 * Local-first song store.
 *
 * The device (localStorage) is the source of truth so the app works with no
 * network — critical for practice rooms and live shows. Supabase is a
 * background sync target: changes made offline are queued and pushed when a
 * connection and session are available.
 */

const SONGS_KEY = 'metronom.songs.v1';
const PENDING_KEY = 'metronom.pending.v1';
/**
 * User's manual song order (list of ids). Kept apart from the song list
 * because remote sync replaces that list wholesale. Synced to the
 * songs.position column when signed in.
 */
const ORDER_KEY = 'metronom.order.v1';
/** Setlists, newest first. Synced to the setlists table when signed in. */
const SETLISTS_KEY = 'metronom.setlists.v1';

type PendingOp =
  | { type: 'upsert'; song: Song }
  | { type: 'delete'; id: string }
  // The order to push is read at push time, so one queued op covers any
  // number of reorders. `at` makes each reorder a distinct op (see sync).
  | { type: 'order'; at: number }
  | { type: 'setlist'; setlist: Setlist }
  | { type: 'setlist-delete'; id: string };

/** Ops with the same key replace each other in the queue. */
function opKey(op: PendingOp): string {
  switch (op.type) {
    case 'order':
      return '__order__';
    case 'upsert':
      return op.song.id;
    case 'delete':
      return op.id;
    case 'setlist':
      return `setlist:${op.setlist.id}`;
    case 'setlist-delete':
      return `setlist:${op.id}`;
  }
}

const isSetlistOp = (op: PendingOp) => op.type === 'setlist' || op.type === 'setlist-delete';

/** The setlists table doesn't exist yet (database not migrated). */
const isMissingTable = (error: { code?: string } | null) =>
  error?.code === 'PGRST205' || error?.code === '42P01';

interface SetlistRow {
  id: string;
  name: string;
  song_ids: string[] | null;
  created_at: string;
}

const sameOp = (a: PendingOp, b: PendingOp) =>
  JSON.stringify(a) === JSON.stringify(b);

interface SongRow {
  id: string;
  user_id: string;
  name: string;
  bpm: number;
  time_signature: string;
  sections: Section[];
  position?: number | null;
  created_at: string;
  updated_at: string;
}

function rowToSong(row: SongRow): Song {
  return {
    id: row.id,
    name: row.name,
    bpm: row.bpm,
    timeSignature: row.time_signature as Song['timeSignature'],
    sections: row.sections,
  };
}

// ---------- Local storage ----------

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch (e) {
    // Corrupt or unreadable storage: the user's songs would seem to vanish.
    reportError(e, 'store.read', { key });
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // Usually storage full: the change is not saved on the device.
    reportError(e, 'store.write', { key });
  }
}

export function loadLocalSongs(): Song[] {
  return readJson<Song[]>(SONGS_KEY, []);
}

function saveLocalSongs(songs: Song[]): void {
  writeJson(SONGS_KEY, songs);
}

function getPending(): PendingOp[] {
  return readJson<PendingOp[]>(PENDING_KEY, []);
}

function setPending(ops: PendingOp[]): void {
  writeJson(PENDING_KEY, ops);
}

/** Queue an op, replacing any earlier op with the same key. */
function enqueue(op: PendingOp): void {
  const key = opKey(op);
  setPending([...getPending().filter((p) => opKey(p) !== key), op]);
}

/**
 * How many changes aren't on the server yet: each song saved or deleted, or
 * 1 for a reordered list when that's all. (Adding a song also saves the
 * order; that isn't counted as a second change.)
 */
export function unsyncedChanges(): number {
  const pending = getPending();
  const songs = pending.filter((op) => op.type !== 'order').length;
  return songs || (pending.length ? 1 : 0);
}

/** The order goes last: it can only place songs the server already has. */
const uploadOrder = (ops: PendingOp[]) => [
  ...ops.filter((op) => op.type !== 'order'),
  ...ops.filter((op) => op.type === 'order'),
];

export function clearLocalData(): void {
  localStorage.removeItem(SONGS_KEY);
  localStorage.removeItem(PENDING_KEY);
  localStorage.removeItem(ORDER_KEY);
  localStorage.removeItem(SETLISTS_KEY);
}

// ---------- Setlists ----------

export function loadSetlists(): Setlist[] {
  return readJson<Setlist[]>(SETLISTS_KEY, []);
}

/** Creates (at the front) or updates a setlist: its name, songs or order. */
export function saveSetlist(setlist: Setlist): void {
  const all = loadSetlists();
  const idx = all.findIndex((s) => s.id === setlist.id);
  if (idx >= 0) all[idx] = setlist;
  else all.unshift(setlist);
  writeJson(SETLISTS_KEY, all);
  enqueue({ type: 'setlist', setlist });
  void syncWithRemote();
}

/** Deletes the setlist only; its songs stay. */
export function deleteSetlist(id: string): void {
  writeJson(
    SETLISTS_KEY,
    loadSetlists().filter((s) => s.id !== id)
  );
  enqueue({ type: 'setlist-delete', id });
  void syncWithRemote();
}

/** Songs in the user's order; ones not yet placed keep their order at the end. */
function applyOrder(songs: Song[]): Song[] {
  const order = readJson<string[]>(ORDER_KEY, []);
  const rank = new Map(order.map((id, i) => [id, i]));
  return songs
    .map((song, i) => ({ song, key: rank.get(song.id) ?? order.length + i }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.song);
}

export function saveSongOrder(ids: string[]): void {
  writeJson(ORDER_KEY, ids);
  enqueue({ type: 'order', at: Date.now() });
  void syncWithRemote();
}

// ---------- Public API (local-first) ----------

export function loadSongs(): Song[] {
  return applyOrder(loadLocalSongs());
}

export function saveSong(song: Song): void {
  const songs = loadLocalSongs();
  const idx = songs.findIndex((s) => s.id === song.id);
  const isNew = idx < 0;
  // New songs go at the top. The order is saved too (after the song itself
  // in the queue): otherwise the server would list it last, by creation date,
  // and the next sync would move it to the bottom.
  const order = isNew ? [song.id, ...applyOrder(songs).map((s) => s.id)] : null;
  if (isNew) songs.unshift(song);
  else songs[idx] = song;
  saveLocalSongs(songs);
  enqueue({ type: 'upsert', song });
  if (order) {
    writeJson(ORDER_KEY, order);
    enqueue({ type: 'order', at: Date.now() });
  }
  void syncWithRemote();
}

export function deleteSong(id: string): void {
  saveLocalSongs(loadLocalSongs().filter((s) => s.id !== id));
  enqueue({ type: 'delete', id });
  // ...and from every setlist it was in.
  const setlists = loadSetlists();
  for (const setlist of setlists) {
    if (!setlist.songIds.includes(id)) continue;
    setlist.songIds = setlist.songIds.filter((x) => x !== id);
    enqueue({ type: 'setlist', setlist });
  }
  writeJson(SETLISTS_KEY, setlists);
  void syncWithRemote();
}

// ---------- Remote sync ----------

/**
 * Takes the server's setlists, unless a local change to one is still waiting
 * (then the next sync pushes it first) or the table doesn't exist yet.
 */
async function pullSetlists(): Promise<void> {
  const { data, error } = await supabase
    .from('setlists')
    .select('id, name, song_ids, created_at')
    .order('created_at', { ascending: false });
  if (isMissingTable(error)) return;
  if (error) throw error;
  if (getPending().some(isSetlistOp)) return;
  writeJson(
    SETLISTS_KEY,
    ((data ?? []) as SetlistRow[]).map((r) => ({
      id: r.id,
      name: r.name,
      songIds: r.song_ids ?? [],
      createdAt: Date.parse(r.created_at) || undefined,
    }))
  );
}

let syncing = false;
/** A sync was requested while one was running; run once more after it. */
let rerun = false;

/**
 * Push queued offline changes to Supabase, then pull the remote list into the
 * local store. Returns the fresh song list, or null when sync was not
 * possible (offline, not configured, not signed in, or already running).
 */
export async function syncWithRemote(): Promise<Song[] | null> {
  if (!isSupabaseConfigured) return null;
  if (syncing) {
    rerun = true;
    return null;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  syncing = true;
  try {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    // Otherwise a login problem looks like being signed out, and sync just
    // stops without a trace.
    if (userError) reportAuthError(userError, 'auth.get-user');
    if (!user) return null;

    // Push queued local changes first so they win over stale remote rows.
    for (const op of uploadOrder(getPending())) {
      let done = true;
      if (op.type === 'upsert') {
        const { error } = await supabase.from('songs').upsert({
          id: op.song.id,
          user_id: user.id,
          name: op.song.name,
          bpm: op.song.bpm,
          time_signature: op.song.timeSignature,
          sections: op.song.sections,
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
      } else if (op.type === 'delete') {
        const { error } = await supabase.from('songs').delete().eq('id', op.id);
        if (error) throw error;
      } else if (op.type === 'setlist' || op.type === 'setlist-delete') {
        const { error } =
          op.type === 'setlist'
            ? await supabase.from('setlists').upsert({
                id: op.setlist.id,
                user_id: user.id,
                name: op.setlist.name,
                song_ids: op.setlist.songIds,
                // Made offline, it may be uploaded after a newer one: keep
                // its own time so every device lists them the same way.
                ...(op.setlist.createdAt && {
                  created_at: new Date(op.setlist.createdAt).toISOString(),
                }),
                updated_at: new Date().toISOString(),
              })
            : await supabase.from('setlists').delete().eq('id', op.id);
        if (isMissingTable(error)) {
          // Database not migrated: setlists stay on this device until it is.
          reportWarning('setlists table is missing', 'store.setlists-missing');
          done = false;
        } else if (error) {
          throw error;
        }
      } else {
        const ids = applyOrder(loadLocalSongs()).map((s) => s.id);
        const { error } = await supabase.rpc('set_song_order', {
          song_ids: ids,
        });
        if (error?.code === 'PGRST202') {
          // Database not migrated: keep the op for later, and don't let it
          // block syncing songs.
          reportWarning('set_song_order is missing', 'store.order-missing');
          done = false;
        } else if (error) {
          throw error;
        }
      }
      // Drop each op as it lands so a mid-sync failure retries only the
      // rest. Re-read the queue: if the same song was edited (or the list
      // reordered) while this request was in flight, the newer op replaced
      // this one and must stay.
      if (done) setPending(getPending().filter((p) => !sameOp(p, op)));
    }

    let positionSynced = true;
    let { data, error } = await supabase
      .from('songs')
      .select('*')
      .order('position', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });
    if (error?.code === '42703') {
      // No position column (database not migrated).
      reportWarning('songs.position is missing', 'store.position-missing');
      positionSynced = false;
      ({ data, error } = await supabase
        .from('songs')
        .select('*')
        .order('created_at', { ascending: true }));
    }
    if (error) throw error;

    const rows = (data ?? []) as SongRow[];
    // Adopt the server's order unless a local reorder is still waiting to be
    // pushed, or nobody has ever ordered the list there.
    const orderPending = getPending().some((p) => p.type === 'order');
    if (
      positionSynced &&
      !orderPending &&
      rows.some((r) => r.position !== null && r.position !== undefined)
    ) {
      writeJson(
        ORDER_KEY,
        rows.map((r) => r.id)
      );
    }

    const songs = rows.map(rowToSong);
    saveLocalSongs(songs);
    await pullSetlists();
    return applyOrder(songs);
  } catch (e) {
    // Queued changes stay queued and are retried on the next sync.
    if (isNetworkError(e)) console.warn('Sync paused: no connection');
    else reportError(e, 'store.sync');
    return null;
  } finally {
    syncing = false;
    if (rerun) {
      rerun = false;
      setTimeout(() => void syncWithRemote(), 0);
    }
  }
}
