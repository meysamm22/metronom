import { reportError } from './report';

/** Small settings kept on the device. */

const COUNT_IN_KEY = 'metronom.countIn';
const OPEN_LIST_KEY = 'metronom.openList';

/** The setlist open on the song list (null: All songs), kept between launches. */
export function openListPreferred(): string | null {
  try {
    return localStorage.getItem(OPEN_LIST_KEY);
  } catch (e) {
    reportError(e, 'preferences.read', { key: OPEN_LIST_KEY });
    return null;
  }
}

export function setOpenListPreferred(id: string | null): void {
  try {
    if (id) localStorage.setItem(OPEN_LIST_KEY, id);
    else localStorage.removeItem(OPEN_LIST_KEY);
  } catch (e) {
    reportError(e, 'preferences.write', { key: OPEN_LIST_KEY });
  }
}

/** Play a count-in bar when starting mid-song. On unless turned off. */
export function countInPreferred(): boolean {
  try {
    return localStorage.getItem(COUNT_IN_KEY) !== '0';
  } catch (e) {
    reportError(e, 'preferences.read', { key: COUNT_IN_KEY });
    return true;
  }
}

export function setCountInPreferred(on: boolean): void {
  try {
    localStorage.setItem(COUNT_IN_KEY, on ? '1' : '0');
  } catch (e) {
    reportError(e, 'preferences.write', { key: COUNT_IN_KEY });
  }
}
