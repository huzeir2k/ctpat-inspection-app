# CTPAT Inspection: the app

Expo SDK 54, React Native and TypeScript, with file-based routes (expo-router).

## Run

```bash
npm install
npm start          # then press a (Android), i (iOS) or w (web)
```

Create `.env.local` first. It is git-ignored; keep it that way.

```
EXPO_PUBLIC_API_URL=http://localhost:3000
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-or-publishable-key
# EXPO_PUBLIC_GOOGLE_SIGN_IN=true    # only once Google sign-in is set up in Supabase
```

Everything starting with `EXPO_PUBLIC_` is built into the app and can be read by anyone who has
it, so never put the Supabase service role key here. On a real phone, `localhost` is the phone
itself: use your computer's network address, or change it in Settings > Advanced.

## Build

The profiles are in [eas.json](eas.json), including the server addresses that go into the build.

```bash
npx eas-cli build --profile preview --platform android      # an APK to test with
npx eas-cli build --profile production --platform android
```

## Where things are

| Folder | What is in it |
| --- | --- |
| `app/*.tsx` | Screens. `_layout.tsx` decides which exist, depending on who is signed in |
| `app/views` | The larger screens: home, inspection, history, settings |
| `app/components` | Shared interface parts |
| `app/services` | API, sign-in, storage, PDFs, email, and the outbox for sending without signal |
| `app/models` | Rules and data without any interface. `theme.ts` holds all sizes and colours |

`app/models/forms.generated.json` is generated from the form definitions in the backend. Do not
edit it: change the backend and run `npm run forms:export` there.

Reports are emailed from the inspector's own mail app with the PDF attached. On the web the PDF is
downloaded and the inspector attaches it.

## Check

```bash
npx tsc --noEmit
npm run lint
```

The browser tests are in [../e2e](../e2e). They cannot test what only exists on a phone, such as
attaching the PDF in the mail app or signatures saved as files, so try those on a preview build.

## Security updates

Do not run `npm audit fix` here, with or without `--force`. It installs a second React Native and
the Android build fails. Update single packages with `npm update <name>` instead, then run the
checks above, `npx expo-doctor` and the browser tests.

`npm audit` still lists `brace-expansion`, `decode-uri-component`, `glob`, `image-size`,
`minimatch`, `semver`, `tar` and the Expo and React Native packages that use them. Their fixed versions
do not fit Expo SDK 54. They are build tools that only handle this project's own files, except
`decode-uri-component`, which is in the app but not used by expo-router to read links. Upgrading
Expo is the way to clear them.

The `overrides` in `package.json` are there for the same reason: they replace vulnerable versions
of `postcss` and `uuid`. Check whether they are still needed after an Expo upgrade.
