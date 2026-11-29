import { AUTH_STORAGE_KEY, supabase } from './supabase';
import { reportAuthError } from './report';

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
