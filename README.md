# Segno Cue

Click and spoken cues that guide musicians through every section of a song. Map out a song's sections, set the tempo and time signature, and the app counts you in and calls out what's next ("chorus, 2, 3, 4") on the beat. Runs as a native iOS/Android app via [Capacitor](https://capacitorjs.com/) (and as a web app/PWA).

The name comes from the *segno* (𝄋), the score marking that tells players where to go next.

## Mobile apps (Capacitor)

The app is fully offline-capable: songs are stored on the device (localStorage) and sync to Supabase in the background when online. All click/cue audio ships inside the app binary.

### Build for iOS (requires a Mac with Xcode)

```bash
npm install
npm run ios   # builds the web app, syncs, and opens Xcode
```

In Xcode: select your signing team under Signing & Capabilities, then build/run on a device or archive for App Store submission. An Apple Developer account is required for device installs and App Store distribution.

The iOS shell is preconfigured for live use:

- `AVAudioSession` is set to the `playback` category (`AppDelegate.swift`), so the click ignores the ring/silent switch and can mix with backing tracks.
- `UIBackgroundModes: audio` is enabled in `Info.plist`.
- The screen is kept awake while a song is playing (keep-awake plugin), so the look-ahead scheduler is never suspended mid-song.

### Build for Android

```bash
npm install
npm run android   # builds the web app, syncs, and opens Android Studio
```

### Supabase configuration

Create a `.env` file with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` before building. Without them the app still works in local-only mode (no account/sync).

Database changes are in `supabase/migrations/`. Apply new ones in the Supabase SQL editor (paste the file and run it) or with `supabase db push`. Until `20261206000000_setlists.sql` is applied, setlists work on each device but don't sync.

## Tests

```bash
npm test            # run once
npm run test:watch  # re-run on save
```

- `src/audioEngine.test.ts`: click timing (exact 60/BPM spacing, no drift, no late clicks after a UI stall), accents, cue words, beat lights vs. sound on iOS and Android, stop/restart/finish.
- `src/types.test.ts`: every time signature's beats, accents, grouping and default cue; demo songs are playable.
- `src/store.test.ts`: offline saving, the upload queue, sync with a fake Supabase, and song order across devices (including before the order migration).
- `src/session.test.ts`: logging out with the real Supabase client (online, offline, bad Wi-Fi, server error, expired login), including reopening the app.
- `src/onboarding.test.ts`, `src/tour.test.ts`, `src/welcomeArt.test.ts`: who sees the welcome pages and tour, every tour step still points at something on screen, and the welcome drawings.
- `src/playback.test.ts`: each section's own tempo and time signature (keeping the pulse across meters), starting mid-song, the count-in, song length.
- `src/setlists.test.ts` and the setlist part of `src/store.test.ts`: setlists, their order, syncing them (also before the migration), and deleting songs or setlists.
- `src/visualMode.test.ts`, `src/stageSignals.test.ts` and the silent part of `src/audioEngine.test.ts`: Visual mode's countdown, section colours, which beats vibrate or flash, its settings, and a silent click that keeps exact time.
- `src/songForm.test.ts`: what stops a song from being saved and the message shown, and when Cancel asks first.
- `src/appFeedback.test.ts`: when the store rating is asked for (and not asked again), and sharing the app with or without a link.
- `src/report.test.ts`, `src/sentry.test.ts`, `src/cueAudio.test.ts`: error reporting, what data leaves the phone, cue loading on iOS.

## Welcome pages and tour

New users see two welcome pages (`Welcome.tsx`) and then a six-step tour (`Tour.tsx`), each once per device. People already using the app see neither; the **?** button starts the tour again. Steps are in `src/tour.ts` and point at elements with a matching `data-tour` attribute, so keep those when changing the screens.

## Ratings and sharing

After 3 plays (a song played to the end, or for 30 seconds), the app asks for a store rating with the stores' own prompt, the next time someone goes back to the song list: never during a song or between songs in the player. It asks again only after 4 months and 10 more plays, and the store decides whether the prompt really shows. In debug builds iOS always shows it; Android shows it only for an app installed from Google Play.

**Share Segno Cue** (under the song list) opens the phone's share sheet. **When the app is published, put its links in `src/appLinks.ts`**: until then it shares the text without a link.

## Error reporting (Sentry)

All errors go through `src/report.ts`. In release builds of the iOS/Android apps they are sent to Sentry (EU region, Frankfurt); development builds and the website send nothing. No personal data is sent: no user, IP, email or song content (see `src/sentry.ts`).

**Every caught error must be reported.** Lint fails if a `catch` or `.catch()` in `src/` doesn't call one of these:

- `reportError(error, 'area.what')`: anything unexpected.
- `reportAuthError(error, 'auth.what')`: login and session errors. Never sends the message (it can contain an email), and skips wrong passwords, being signed out and being offline.
- `reportWarning('text', 'area.what')`: problems without an error, such as late clicks or interrupted audio.

Lint can't see errors that are returned instead of thrown (Supabase's `{ error }`), or Swift and Java code, so check those by hand. In native code use `SentrySDK.capture(error:)` or `Sentry.captureException(e)`.

Sentry starts twice: first natively (`AppDelegate.swift`, `SegnoCueApplication.java`) to catch crashes at launch, then from `src/sentry.ts` with the full settings. When updating `@sentry/capacitor`, update the `sentry-android` version in `android/app/build.gradle` to match.

- `VITE_SENTRY_DSN` in `.env` turns it on (run `npm run sync` after changing it). The DSN is public by design (it can only send reports).
- Readable stack traces: create `.env.sentry-build-plugin` (gitignored) with `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT`. Builds then upload source maps and delete them, so they never ship.
- Check that reports arrive: `VITE_SENTRY_TEST=1 npm run sync`, run the app once, then rebuild normally with `npm run sync`. Never ship a test build.

---

# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```
