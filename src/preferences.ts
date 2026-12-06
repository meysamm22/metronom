import { reportError } from './report';

/** Small settings kept on the device. */

const COUNT_IN_KEY = 'metronom.countIn';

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
