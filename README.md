# DracoEngine to APK and EXE

Turns a game exported from the DracoEngine editor (the **Download .zip** button) into an Android app (`.apk`)
and a Windows app (`.exe`). Anyone can use the website: no account, no keys, no settings.

The .zip from the editor only holds the game's text (`_assets.json` and `_scenes.json`); the pictures and
sounds are still links to the internet. This converter **downloads every one of those links, packs the files
inside the app and rewrites the links to local files**, so the game runs without internet.

## How a visitor uses it

1. Open the website and drag the game's .zip onto the page. The page reads it and shows how many images and
   sounds will be packed.
2. Choose what to build (APK, EXE or both) and the Android screen orientation, then press **Build app**.
3. The page shows the progress (usually 5 to 15 minutes) and then the download buttons. The files are also in
   the **Releases** tab of the GitHub repository.

## How it works

```
 visitor's browser ──zip──▶ converter website ──(GitHub token, kept on the server)──▶ GitHub repository
        ▲                    (Railway or Vercel)                                          │
        │                                                                                 ▼
        └──────────── progress and download links ◀──────────── GitHub Actions builds the APK / EXE
```

Visitors never need a token: the website holds **one** GitHub token on its server, uploads the visitor's zip to a
branch called `uploads`, starts the build workflow and reports back. The token is never sent to a browser, is
not part of any page, and is not stored in the repository. The APK is signed with a one-off key created during
the build, so no signing secret is needed either.

## Put it on the web (Railway or Vercel)

You do this once. Besides the repository itself you need **one GitHub token**, and nothing else.

### 1. Make the token

GitHub, **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**:

- Repository access: **Only select repositories**, and pick this repository.
- Repository permissions: **Contents: Read and write** and **Actions: Read and write**. (Metadata: Read-only is added automatically.)
- Choose an expiry date you are comfortable with. When it runs out the page says the build service is
  unavailable and the server log says the token is wrong or expired: make a new token and replace the variable.

Keep the repository **public**: GitHub Actions is free for public repositories, and the finished apps are
published as public downloads.

### 2a. Railway

1. Railway: **New Project > Deploy from GitHub repo** and choose this repository. Railway finds the `Dockerfile` and builds it.
2. Open the service, **Variables**, and add
   - `GITHUB_TOKEN` = the token from step 1
   - `GITHUB_REPO` = `your-name/your-repository`
3. **Settings > Networking > Generate Domain**. That address is your website.
4. Optional: **Settings > Deploy > Healthcheck Path** = `/healthz`.

Leave the deploy branch on `main`. Uploads go to the `uploads` branch, so visitors never trigger a redeploy.

### 2b. Vercel

1. Vercel: **Add New > Project**, import this repository, Framework Preset **Other**. Leave the build settings empty: `vercel.json` already says what to do (it serves `docs/` and the functions in `api/`).
2. **Environment Variables**: `GITHUB_TOKEN` and `GITHUB_REPO`, as above.
3. **Deploy**.

Vercel accepts uploads up to 4.5 MB. Game exports are normally a few kilobytes (the pictures and sounds are links), so the default limit of 4 MB is plenty. Do not raise `MAX_ZIP_BYTES` above that on Vercel.
`vercel.json` stops Vercel from building the `uploads` branch; if you change `UPLOAD_BRANCH`, change the name there too.
Vercel runs the API as short-lived functions, so the per-visitor limits below are best-effort there; the real brake is `MAX_ACTIVE_BUILDS`, which is checked against GitHub itself.

### 3. Settings (environment variables of the website)

| Variable | Default | Meaning |
| --- | --- | --- |
| `GITHUB_TOKEN` | required | The token from step 1. |
| `GITHUB_REPO` | required | `owner/name` of this repository. |
| `GITHUB_BRANCH` | the repository's default branch | Branch that holds the workflow files. |
| `UPLOAD_BRANCH` | `uploads` | Branch where uploaded zips are kept until the build has read them. |
| `MAX_ZIP_BYTES` | `4000000` | Largest upload accepted. |
| `MAX_ASSET_LINKS` | `3000` | Most image/sound links one game may have. |
| `MAX_ACTIVE_BUILDS` | `6` | Builds allowed to run at the same time; others are asked to wait. |
| `BUILDS_PER_HOUR_PER_IP` | `8` | Builds one visitor may start per hour. `0` switches it off. |
| `MAX_BUILDS_PER_HOUR` | `120` | Builds the whole website accepts per hour. `0` switches it off. |
| `RETENTION_DAYS` | `14` | Days a finished build stays downloadable (also set the repository variable of the same name if you change it, see below). |
| `TRUST_PROXY_HOPS` | `0` | Extra public proxies (for example a CDN) between the host and the visitor. Only needed if the log says a proxy address reached the limit. |
| `PORT`, `HOST` | `3000`, `0.0.0.0` | Set by Railway; for other hosts. |

If something is missing or mistyped the website still starts, tells visitors that it is not connected yet, and
the server log lists what is wrong.

### 4. What cleans up

- The uploaded zip is deleted from the `uploads` branch as soon as the build has read it (the **Remove uploaded zip** job).
- Every night (`.github/workflows/cleanup.yml`) releases made through the website are deleted after `RETENTION_DAYS` days (default 14), and the `uploads` branch is deleted while no build is running. Releases you built yourself, without the website, are never touched. To change the number of days, set the repository variable `RETENTION_DAYS` (**Settings > Secrets and variables > Actions > Variables**) and the same variable on the website.
- GitHub pauses scheduled workflows in a repository that has seen no activity for 60 days. Open **Actions > Clean up old builds > Run workflow** to wake it up.

### Optional: the page on GitHub Pages as well

Only if you want a second address. Set the repository variable `CONVERTER_API_URL` to your website's address
(for example `https://my-converter.up.railway.app`) and choose **Settings > Pages > Source: GitHub Actions**.
`.github/workflows/pages.yml` then publishes `docs/` pointed at that server. Without the variable it does nothing.

## Without the website (by hand)

1. Put the zip in the `games/` folder (name: letters, digits, `.`, `_`, `-`).
2. **Actions > Build game (APK / EXE) > Run workflow**, enter `zip_path` (for example `games/my-game.zip`).

## What happens during a build

| Stage | What it does |
| --- | --- |
| Import assets | `tools/prepare-game.mjs` reads the zip, downloads every image, sound and video (including `url(...)` inside style code), recognises the file type from its contents, removes duplicates and writes `game.json` with local links. A failed download is retried 3 times. If some still fail the build stops and lists the dead links (unless *allow_missing* is ticked). Links to private networks (localhost, `10.x`, cloud metadata) are refused, and size limits apply. |
| Remove uploaded zip | Deletes the visitor's zip from the `uploads` branch. |
| Android (APK) | Wraps the result with Capacitor, using the game's icon and full-screen mode, builds the APK and signs it with a one-off key. |
| Windows (EXE) | Wraps it with Electron into a single portable `.exe` (no installer). |
| Publish release | Uploads the APK/EXE to the release `build-<number>`. |

The player inside the app is the original DracoEngine player code (`runtime/`), not an imitation, so the game behaves like it does in the editor.

## Good to know

- **Public by design.** The uploaded zip sits on a public branch for the minute or so the build needs it, and the finished apps are public downloads until they expire. Do not use the website for a game that must stay private; use your own private copy of this repository instead.
- **Updating an installed game.** Every APK is signed with a different one-off key, so Android will not install a newer build over an older one: uninstall the old app first (saved progress is lost).
- Links that are not images, sounds or videos (a web page, say) stay links and only work while the player is online.
- The Windows app is not code-signed, so Windows SmartScreen may warn the first time it is opened.
- The app icon is the game's icon if it is a PNG of at least 256 px; otherwise the default icon is used.
- The Android and Windows builds only run on GitHub Actions (they need the Android SDK and Windows). Both have been shown to build a real game ("Bad Days"): the APK holds all assets, has no remote links, uses the game's icon and is signed; the EXE builds with the game's icon.
- Not tested automatically: running the APK on a device or emulator, and running the EXE on real Windows. The Electron shell is tested on Linux (from a folder and from an `app.asar`, laid out like the EXE): the player appears, assets and audio are served and the Exit button closes the app. If something looks wrong on a device, check the build log in the Actions tab.

## Layout

```
docs/                the converter page (served by the website)
server/              the website's backend (Node, no npm packages), used by Railway and by the Vercel functions
api/                 Vercel functions (thin wrappers around server/)
Dockerfile           what Railway builds
vercel.json          what Vercel builds
tools/               asset importer, CI scripts (tools/ci), tests; no npm packages
runtime/             the DracoEngine player packed into every app
shells/android/      Capacitor wrapper (APK)
shells/electron/     Electron wrapper (EXE)
games/               zips built by hand
.github/workflows/   build.yml, cleanup.yml, test.yml, pages.yml
```

## Testing on your own computer

Needs Node 22 and Chrome/Chromium.

```
npm test                                         # importer, backend, workflows, offline player, web page
npm start                                        # the website on http://localhost:3000 (needs GITHUB_TOKEN and GITHUB_REPO)
node tools/prepare-game.mjs game.zip --out out   # only the asset import stage
```

The tests run against a stand-in for GitHub (`tools/fake-github.mjs`), so they need no token and never touch
the real network. Open `out/` with any static server to try a game offline.
