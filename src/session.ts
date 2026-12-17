import { AUTH_STORAGE_KEY, supabase } from './supabase';
import { reportAuthError } from './report';

/**
 * What to ask before logging out. Logging out clears this device, including
 * changes that never reached the server, so those are named when there are
 * any.
 */
export function logOutQuestion(unsynced: number): string {
  if (unsynced === 0) {
    return 'Log out? Your songs and setlists stay in your account and come back when you log in again.';
  }
  return unsynced === 1
    ? "1 change hasn't synced yet and will be lost. Log out anyway?"
    : `${unsynced} changes haven't synced yet and will be lost. Log out anyway?`;
}

/** Everything Supabase keeps on the device for a login. */
function removeSavedLogin(): void {
  for (const suffix of ['', '-code-verifier', '-user']) {
    localStorage.removeItem(AUTH_STORAGE_KEY + suffix);
  }
}

/**
 * Logs out on this device, whatever the network does. Supabase alone keeps
 * the saved login when it can't reach the server, so the user would be
 * logged in again the next time the app opens.
 */
export async function logOut(): Promise<void> {
  // Offline the server can't be told anyway. Removing the login first also
  // keeps signOut() from retrying an expired one for up to 30 s.
  if (!navigator.onLine) removeSavedLogin();
  try {
    // Returns most errors instead of throwing them.
    const { error } = await supabase.auth.signOut();
    if (error) reportAuthError(error, 'auth.sign-out');
  } catch (e) {
    reportAuthError(e, 'auth.sign-out');
  } finally {
    // After signOut(), which waits for any login renewal already running:
    // that could have saved the login again.
    removeSavedLogin();
  }
}
