import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** When false, the app runs fully local (no auth, no sync). */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!isSupabaseConfigured) {
  console.warn(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY — running in local-only mode'
  );
}

// Placeholder credentials keep createClient from throwing when env vars are
// absent; all remote calls are gated on isSupabaseConfigured.
const url = supabaseUrl || 'https://placeholder.supabase.co';

/**
 * Where the login is saved on the device, so logging out can always remove it
 * (see session.ts). Same as Supabase's default: changing it would log
 * everyone out.
 */
export const AUTH_STORAGE_KEY = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;

export const supabase = createClient(url, supabaseAnonKey || 'placeholder-anon-key', {
  auth: { storageKey: AUTH_STORAGE_KEY },
});
