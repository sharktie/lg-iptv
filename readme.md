# LG-IPTV
A fast, lightweight IPTV player built for webOS TVs by LG.

## Features
- Fast and lightweight IPTV client for webOS
- Supports M3U playlists and Xtream Codes API
- Live TV with EPG timeline, favourites, favourite whole categories, and catch-up
- Multiview — up to four live channels at once, one audio (BLUE button)
- VOD and series browser with resume, search and OpenSubtitles lookup
- Clean and remote-friendly UI
- No ads, no bundled channels
- Auto-update support via Homebrew
- Manual Dev Mode sideloading supported

## Installation

### Option 1 — Install via Homebrew (Recommended)

Add the repository:
```
https://raw.githubusercontent.com/sharktie/lg-iptv/main/webosbrew/index.json
```
Install the app


---

### Option 2 — Manual Installation (Dev Mode)

1. Download the latest `.ipk` file:  
   https://github.com/sharktie/lg-iptv/releases/latest
2. Enable Developer Mode on your LG TV.
3. Install webOS Dev Manager on your computer:  
   https://github.com/webosbrew/dev-manager-desktop
4. Connect to your TV via Dev Manager.
5. Click “Install App” and select the `.ipk` file.

---

## How to Enable Developer Mode on Your LG TV

1. Open LG Content Store → install **Developer Mode** app.  
2. Sign in with your LG Developer account:  
   https://webostv.developer.lge.com/
3. Open the app → enable **Developer Mode** → TV reboots.
4. Reopen Developer Mode → note your TV’s IP.
5. Open Dev Manager → add your TV using that IP.
6. You can now sideload apps.

---

## Configuration
1. Launch LG-IPTV.
2. Enter your M3U URL or Xtream login.
3. Channels load automatically.

(No IPTV service included — you must provide your own.)

---

## Supported IPTV Formats
- M3U / M3U8
- Xtream Codes API

---

## Development

Source lives in `js/` and `assets/*.css`; `npm run build` writes `dist/`, and
the pages load `dist/`, never the sources directly. Edit the sources, then
rebuild.

```bash
npm ci
npm run build      # js/ → dist/js (Babel), polyfill bundle, assets/*.css → dist/css
npm run lint       # fails on any API or CSS feature the oldest TVs lack
npm test           # unit tests, then end-to-end tests in Chrome
```

Without Google Chrome installed, run the browser tests in Edge:
`PW_CHANNEL=msedge npm run test:e2e`.

**CI runs all of this on every push to `main`, and only releases if it all
passes.** A failing test or lint blocks the release; the Playwright report is
attached to the failed run.

### What the build does for old TVs

The targets are the `browserslist` in `package.json`: Chromium 38 (webOS 3)
and Safari 7-era WebKit (webOS 1/2).

- **JavaScript syntax** — Babel compiles to ES5.
- **JavaScript built-ins** — `dist/js/vendor/compat.js`, built by
  `tools/build-compat.js` from core-js, whatwg-fetch and abortcontroller-polyfill.
  It's a short, explicit list of modules (the whole of core-js would be ~450 KB
  on every page). `js/polyfills.js` keeps the two DOM shims those don't cover.
- **CSS** — `tools/build-css.js` (PostCSS): a resolved copy of every
  `var(--…)` declaration, since webOS 3 has no custom properties and renders
  black on black without them (the build fails if one can't be resolved);
  autoprefixer's `-webkit-` copies; and margin fallbacks for flex `gap` under
  `html.no-flex-gap`, which `assets/boot.js` sets on engines without it.

### Tests

- `tests/unit/` — Node's built-in runner, against the built `dist/` files in a
  sandbox: storage quota handling, URL normalisation, M3U/XMLTV parsing, data
  shapes, and the polyfill bundle in an engine stripped of Promise/Map/fetch.
- `tests/e2e/` — Playwright, in real Chrome, against `tests/server.js`: a fake
  Xtream panel with tiny real video. It reproduces provider behaviour that has
  broken the app before (.mkv files only served at their true extension, a live
  channel whose playlist freezes for the native player, UTF-8 guide titles).
  Every test also fails if any page logged a script error.

When a bug is reported, add the case to the fake panel or a test first, then
fix it.

### Bug reports from TVs

There's no console on a TV. `assets/boot.js` records every uncaught error
(page, message, file:line, credentials masked) and Settings → Diagnostics shows
them, with **Send a problem report**: a QR code of a plain-text report the user
scans and pastes into Discord.

### Layout

| Path | What lives there |
| --- | --- |
| `assets/boot.js` | Blocking, in every page's `<head>`: the error log, platform detection (video pipeline, flex gap) and the interface scale — all needed before first paint. Not part of the Babel build. |
| `assets/*.css` | Stylesheet sources, built into `dist/css/`. |
| `js/polyfills.js` | The DOM shims no standard polyfill covers (`closest`, `scrollIntoView` options). |
| `js/core/` | `store` (all localStorage, quota-aware), `net` (all HTTP, real timeouts), `dom` (elements, focus ring, key codes), `config` (profiles + every Xtream URL). |
| `js/data/` | `models` (the one shape of each record — channel, category, movie, series, episode, play handover), provider clients `xtream` and `m3u`, `subtitles`, `favourites`. |
| `js/player/` | `codecs` (naming + error text), `preferences` (which engine to try first), `engine` (the tiered `IPTVPlayer`). |
| `js/livetv/` | `state`, `epg`, `channels`, `sidebar`, `pip`, `multiview`. |
| `js/app.js` | Live TV startup and boot. Other pages have one file each: `vod`, `catchup`, `settings`, `home`. |
| `tools/` | The build steps above. |
| `tests/` | Unit and end-to-end tests, the fake panel and its fixtures. |

Script order in each page is a dependency chain, not a preference — the
comments in the HTML say which.

### Notes for webOS

- **Never use the native Fullscreen API.** webOS 5.40 mis-renders it, and
  Chromium's `:fullscreen` UA style forces `transform: none`, which rebuilds the
  video's compositing layer mid-play and resets the TV's decoder. Fullscreen is
  a CSS overlay that changes position and size only.
- **On Chromium ≤ 68 the video is a hardware overlay plane**, not composited
  content. It cannot be rounded, clipped, or pulled into an ancestor's layer —
  do any of those and it silently shows nothing while the audio plays.
  `assets/boot.js` stamps `html.plat-video-plane` for this; see the video-plane
  block in `assets/player.css`.
- **There is no console on a retail TV.** Anything worth debugging is reported
  in Settings → Diagnostics instead.

## Repository
https://github.com/sharktie/lg-iptv

## Community / Support
Discord: https://discord.gg/2UmPGtWcMX
