# Pense-Bête

Household provisions reminder app (Expo SDK 58, expo-router, Netlify Functions, Neon Postgres). Tap a tile to flag a missing item:

| Gesture | State |
|---|---|
| 1 tap | 🌸 pink — day 1 |
| 1 tap, 2 days in a row | 💗 "I forgot, I'll think about it tomorrow" |
| 1 tap, 3 days in a row | 📌 pinned on the home screen ("pense-bête renforcé") |
| 1 tap on a 📌 pinned since yesterday or earlier | 🚨 emergency (the reminder was ignored) |
| 2 taps | ⏰ before coming home tomorrow evening — turns 🚨 by itself on day J+2 if still not bought |
| 3 taps | 🚨 emergency |
| Long press | menu: ✏️ edit · ↺ reset this tile only · 🗑️ delete the tile |

Residents can tap tiles; guests only see what is missing and can send messages.

## Accounts

- Sign in with **first name + password**. An unknown first name creates an account and a household ("Foyer de …") whose first resident it is; rename it in the Foyer tab.
- To **join an existing household**, tick "J'ai une invitation" on the sign-in screen and type its invite code (shown in the Foyer tab, format `PREFIX-XXXX-XXXX`). Newcomers join as **guests**; residents switch any other member between resident and guest in the members list. Wrong codes are rate-limited per IP (10 per hour).
- **Residents stay signed in** (90 days). **Guests don't**: their session ends with the browser session (or the app process on native), and the web sign-in screen then says "you were signed in as a guest to «…» last time".
- Sessions: an HttpOnly cookie on the web; native apps and other non-web clients sign in with the `x-auth-mode: token` header, get the token in the JSON response and send `Authorization: Bearer <token>` (stored with `expo-secure-store` for residents).
- First names are unique across the service (case/accent-insensitive). Passwords are hashed with scrypt; 5 failed attempts lock the account for 5 minutes.

## Architecture

- `src/` — Expo app (web export served by Netlify; native builds call the same API via `EXPO_PUBLIC_API_URL`).
- `netlify/functions/api.mts` — the whole API (`/api/*`), Netlify Functions v2.
- `server/` — Postgres access (`postgres` driver, idempotent schema applied on cold start) and auth.
- `shared/model.ts` — types and business rules used by both sides (taps, streaks, deadlines).
- Database: **Neon Postgres (free plan)** via `NETLIFY_DATABASE_URL` (set on the Netlify site) or `DATABASE_URL` (local `.env`). Netlify Database itself requires a credit-based Netlify plan.

## Run

```bash
npm install
# .env (never committed): DATABASE_URL=postgres://<user>@localhost:5432/pensebete_dev
npx expo export --platform web && netlify dev   # app + API on http://localhost:8888
npm run ios        # set EXPO_PUBLIC_API_URL to the deployed site for native builds
npm run android
npm run typecheck
```

Consecutive-day streaks are computed from the real date of each tile's last tap (`daysSince()` in `lib/db.ts`); the app refreshes at midnight and when it returns to the foreground. In dev builds only, the `+1j` button shifts the clock in memory (never persisted) to test streaks without waiting.

## Structure

```
src/
  app/                      # expo-router routes
    _layout.tsx             # providers + guarded stack (sign-in vs app)
    login.tsx               # sign in / sign up / join with an invite code
    (tabs)/index.tsx        # tiles grid
    (tabs)/messages.tsx     # guest/resident chat
    (tabs)/foyer.tsx        # household name, invite code, members and roles
    provision.tsx           # add / edit (?id=) provision — modal
    checklist.tsx           # shopping checklist — modal
  components/               # Tile, TileGrid, TileMenu, PersonCard (tap statistics), MemberBadge, ...
  lib/
    db.ts                   # API client (cookie on web, bearer token on native)
    layout.ts               # grid formats: mobile 2 cols, Google TV 2 cols, wide (≥1280px) 4 cols
    store.tsx               # React context: loaded data + toast
    theme.ts                # colors, tile look per status, shared styles
```

## Next steps

- Daily push reminder for pinned / "before tomorrow evening" items (`expo-notifications`).
- A "change password" screen.

## Deploy

```bash
# the Netlify site needs NETLIFY_DATABASE_URL (Neon pooled connection string);
# build locally and deploy the output + functions:
npm run deploy   # = expo export (with the APK link) + netlify deploy --prod --no-build --dir dist --functions netlify/functions
```

## Icons

App icon, Android adaptive icon, favicon and Google TV banner are generated from `assets/source/toilet-paper.svg`
by `python3 scripts/make_icons.py` (needs Inkscape and Pillow). The toilet paper roll is the
[Noto Emoji](https://github.com/googlefonts/noto-emoji) U+1F9FB image, © Google, Apache License 2.0.

## Android (phone + Google TV)

- `npm run apk` builds a signed release APK (`public/pense-bete.apk`) pointing at the deployed API. Publish it as the `pense-bete.apk` asset of a GitHub release: the web app links to `releases/latest/download/pense-bete.apk` (sign-in screen, and a 📦 header button in Android / Google TV browsers). `npm run deploy` sets that link and leaves the APK out of the Netlify upload.
- Signing key: `~/.pense-bete/release.keystore` + `keystore.properties` (outside the repo, keep a backup: every update must be signed with it).
- `plugins/withPenseBeteAndroid.js` (applied by `expo prebuild`): release signing, ARM-only ABIs, Google TV launcher + banner, no touchscreen requirement, 10-minute Gradle wrapper timeout.
- On TV (`Platform.isTV`): 2 larger columns, 1.5× text/icons, blue focus ring for D-pad navigation.
- The first build downloads ~1.5 GB (Gradle, Android SDK/NDK, Maven): run it on a fast network.
- Behind a Maven proxy (e.g. Artifactory), set `ARTIFACTORY_URL`, `ARTIFACTORY_USERNAME` and `ARTIFACTORY_PASSWORD` in `~/.gradle/gradle.properties`: the proxy is then searched first, and React Native's large binaries (`com.facebook.react`, `com.facebook.hermes`) come from `~/.m2/repository` or straight from `repo.reactnative.dev`.
- Releases: the signed APK is attached to the GitHub releases of this repository.
