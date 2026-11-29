import { reportError } from './report';

/*
 * What a new user sees once on this device: the welcome pages, then the tour.
 * Kept when logging out, so neither comes back.
 */

const WELCOME_KEY = 'metronom.welcomeSeen';
const TOUR_KEY = 'metronom.tourDone';

function isSet(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch (e) {
    reportError(e, 'onboarding.read', { key });
    // Better to skip the introduction than to show it on every launch.
    return true;
  }
}

function set(key: string): void {
  try {
    localStorage.setItem(key, '1');
  } catch (e) {
    reportError(e, 'onboarding.write', { key });
  }
}

/**
 * Call once at launch. Anyone already using the app before the welcome pages
 * existed doesn't need an introduction (they can start the tour themselves).
 */
export function skipForExistingUser(alreadyUsingApp: boolean): void {
  if (!alreadyUsingApp || isSet(WELCOME_KEY)) return;
  set(WELCOME_KEY);
  set(TOUR_KEY);
}

export const welcomePending = (): boolean => !isSet(WELCOME_KEY);
export const markWelcomeSeen = (): void => set(WELCOME_KEY);

/** The tour follows the welcome pages, until it's finished or skipped. */
export const tourPending = (): boolean => !isSet(TOUR_KEY);
export const markTourDone = (): void => set(TOUR_KEY);
