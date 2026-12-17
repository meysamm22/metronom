import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Report } from './report';

/*
 * Logging out, with the real Supabase client. Only the network and the
 * browser around it are fake, so these tests also notice if a Supabase
 * update changes how the login is stored.
 */

const URL_ = 'https://myproject.supabase.co';
/** Where Supabase keeps the login by default; existing users have it here. */
const KEY = 'sb-myproject-auth-token';

const storage = new Map<string, string>();
const net = { onLine: true };
let requests: string[];
/** Answers requests; throws like fetch does when there is no connection. */
let respond: (path: string) => Response | Promise<Response>;

const noConnection = () => {
  throw new TypeError('Failed to fetch');
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const login = (expiresIn: number, token = 'access') => ({
  access_token: token,
  refresh_token: 'refresh',
  token_type: 'bearer',
  expires_in: expiresIn,
  expires_at: Math.round(Date.now() / 1000) + expiresIn,
  user: { id: 'user-1', email: 'me@example.com' },
});

/** Opens the app: fresh code, same phone storage. */
async function openApp() {
  vi.resetModules();
  const reports: Report[] = [];
  (await import('./report')).setReporter((r) => reports.push(r));
  const { supabase } = await import('./supabase');
  const { logOut } = await import('./session');
  await supabase.auth.initialize();
  await supabase.auth.stopAutoRefresh();
  return { supabase, logOut, reports };
}

/** Is the user logged in the next time the app opens, with a connection? */
async function loggedInAfterRestart() {
  net.onLine = true;
  respond = (path) => (path.includes('/token') ? json(login(3600)) : json({}));
  const { supabase } = await openApp();
  return (await supabase.auth.getSession()).data.session !== null;
}

const savedLoginKeys = () => [...storage.keys()].filter((k) => k.startsWith(KEY));

beforeEach(() => {
  storage.clear();
  storage.set(KEY, JSON.stringify(login(3600)));
  net.onLine = true;
  requests = [];
  respond = () => new Response(null, { status: 204 });

  vi.stubEnv('VITE_SUPABASE_URL', URL_);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
  vi.stubGlobal('navigator', net);
  vi.stubGlobal('document', { visibilityState: 'visible' });
  vi.stubGlobal('location', { href: 'https://localhost/' });
  vi.stubGlobal('window', {
    location: { href: 'https://localhost/' },
    addEventListener() {},
    removeEventListener() {},
  });
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = String(input).replace(URL_, '');
    requests.push(path);
    return respond(path);
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('always asks before logging out, and says when changes would be lost', async () => {
  const { logOutQuestion } = await import('./session');
  expect(logOutQuestion(0)).toMatch(/^Log out\? Your songs and setlists stay in your account/);
  expect(logOutQuestion(1)).toMatch(/^1 change hasn't synced/);
  expect(logOutQuestion(3)).toMatch(/^3 changes haven't synced/);
});

it('keeps the login where Supabase does by default, so nobody is logged out', async () => {
  await openApp();
  const { createClient } = await import('@supabase/supabase-js');
  const byDefault = createClient(URL_, 'anon').auth as unknown as { storageKey: string };
  expect((await import('./supabase')).AUTH_STORAGE_KEY).toBe(byDefault.storageKey);
  expect(byDefault.storageKey).toBe(KEY);
});

it('starts logged in (checks the test setup)', async () => {
  expect(await loggedInAfterRestart()).toBe(true);
});

it('online: tells the server and removes the saved login', async () => {
  const { logOut, reports } = await openApp();
  await logOut();

  expect(requests.some((r) => r.startsWith('/auth/v1/logout'))).toBe(true);
  expect(savedLoginKeys()).toEqual([]);
  expect(reports).toEqual([]);
  expect(await loggedInAfterRestart()).toBe(false);
});

it('offline: stays logged out after reopening the app', async () => {
  const { logOut, reports } = await openApp();
  net.onLine = false;
  respond = noConnection;
  await logOut();

  expect(savedLoginKeys()).toEqual([]);
  expect(reports).toEqual([]);
  expect(await loggedInAfterRestart()).toBe(false);
});

it('phone says online but requests fail (bad Wi-Fi): also stays logged out', async () => {
  const { logOut } = await openApp();
  respond = noConnection;
  await logOut();

  expect(savedLoginKeys()).toEqual([]);
  expect(await loggedInAfterRestart()).toBe(false);
});

it('server error: stays logged out, and the error is reported', async () => {
  const { logOut, reports } = await openApp();
  respond = () => json({ message: 'me@example.com' }, 500);
  await logOut();

  expect(savedLoginKeys()).toEqual([]);
  expect(reports.map((r) => r.where)).toEqual(['auth.sign-out']);
  expect(reports[0].error.message).not.toContain('me@example.com');
  expect(await loggedInAfterRestart()).toBe(false);
});

it('offline with an expired login: logs out at once, without 30 s of retries', async () => {
  const { logOut } = await openApp();
  storage.set(KEY, JSON.stringify(login(-60)));
  net.onLine = false;
  respond = noConnection;

  const started = Date.now();
  await logOut();
  expect(Date.now() - started).toBeLessThan(1000);
  expect(savedLoginKeys()).toEqual([]);
  expect(await loggedInAfterRestart()).toBe(false);
});

it('a login renewal that finishes during logout does not log back in', async () => {
  const { supabase, logOut } = await openApp();
  storage.set(KEY, JSON.stringify(login(-60)));
  let finishRenewal!: () => void;
  const renewed = new Promise<void>((r) => (finishRenewal = r));
  respond = async (path) => {
    if (!path.includes('/token')) return noConnection();
    await renewed;
    return json(login(3600, 'renewed'));
  };

  const renewing = supabase.auth.getSession();
  await vi.waitFor(() => expect(requests.some((r) => r.includes('/token'))).toBe(true));
  net.onLine = false;
  const loggingOut = logOut();
  finishRenewal();
  await Promise.all([renewing, loggingOut]);

  expect(savedLoginKeys()).toEqual([]);
  expect(await loggedInAfterRestart()).toBe(false);
});
