import { existsSync, readFileSync } from 'node:fs';
import type { CapacitorConfig } from '@capacitor/cli';

/** The same .env value the web code uses, so there is only one copy. */
function sentryDsn(): string | undefined {
  if (process.env.VITE_SENTRY_DSN) return process.env.VITE_SENTRY_DSN;
  if (!existsSync('.env')) return undefined;
  return /^VITE_SENTRY_DSN=(\S+)/m.exec(readFileSync('.env', 'utf8'))?.[1];
}

const dsn = sentryDsn();

const config: CapacitorConfig = {
  appId: 'com.meysamzarei.metronom',
  appName: 'Segno Cue',
  webDir: 'dist',
  backgroundColor: '#0f172a',
  // Read by AppDelegate.swift and SegnoCueApplication.java to start crash
  // reporting before the web code loads. Not a real plugin.
  plugins: dsn ? { CrashReporting: { dsn } } : {},
};

export default config;
