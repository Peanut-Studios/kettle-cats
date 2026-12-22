# Kettle Cats

A cozy idle tea house run by sleepy cats. Adopt cats, give each one a station, pet them (a purring cat works twice as fast), decorate the rooms with hearts and let the kettle sing while you are away. The goal is the Moon Festival: open all four rooms and build the Mooncake Oven to level 25. Then the tea house keeps going.

`GAME.md` is the design and the scope, `docs/ARCHITECTURE.md` the contract between modules, `CLAUDE.md` the repo rules. Plain JavaScript modules, HTML and CSS: no engine, no build step, `game/` is the web build.

## Commands
```bash
npm run dev               # serve game/ on http://127.0.0.1:8080/ (?seed=123 fixed seed, ?fresh ignore the save, ?manual stop the clock)
node tests/playtest.mjs   # rule checks + the bot plays whole games (pacing to room 2 and to the Moon Festival)
node tests/smoke.mjs      # the bot plays through the real page in Chromium by clicking; screenshots to build/screens
tools/verify.sh           # everything above + the web build in build/web
node tools/audio_check.mjs  # renders every sound offline: peak / RMS dBFS, no silence, no clipping, play() starts instantly
node tools/cover.mjs      # itch.io cover to itch/cover.png, from tools/cover.html
python3 tools/import_pixel_art.py [/tmp/art]  # cut and pack the pixel art (sources listed in the script and CREDITS.md)
node tools/pixel_shots.mjs build/pixel-shots rooms  # every room by day, by night in the rain, with and without decor
tools/ship.sh             # butler push build/web to itch.io (CI does this from main)
```
Playwright: `npm ci && npx playwright install chromium` (CI does this). To listen to every sound by hand, serve the repo root (`node tools/serve.mjs . 8080`) and open http://127.0.0.1:8080/tools/audio_check.html.

## Layout
- `game/`: the web build. `index.html`, `css/style.css` (colors in `:root`), `js/`: `data.js` content and tuning, `logic.js` rules (pure, runs in Node), `bot.js` playtest bot, `scene.js` and `sprites.js` the canvas, `audio.js` the Web Audio synth (sound effects and generative music, no audio files), `main.js`, `ui.js` and `save.js` the page and saving. `rooms.js` the four room dioramas. `assets/` pixel art (`assets/pixel/`) and fonts (Jersey 15, Quicksand).
- `tests/`: `playtest.mjs` (Node) and `smoke.mjs` (Chromium).
- `tools/`: verify, ship, cover, audio check, art import, dev server.
- `itch/`: `cover.png` (630x500), `embed.json` (1280x720, fullscreen button, mobile friendly, landscape), `page.json` (store page: tagline, genre, tags, description).
- Credits for every outside asset are in `CREDITS.md`.

## itch.io
Nothing to do on the itch.io page by hand. The repo needs the secret `BUTLER_API_KEY` (the itch.io slug defaults to the repo name; set the repo variable `ITCH_GAME` if it differs). Every 15 minutes the itch-covers job on the studio PC (TELETRAAN1) uploads `itch/cover.png` as the cover, ticks "This file will be played in the browser" on the `html5` upload, sets the embed from `itch/embed.json` and the store page from `itch/page.json`. Never leave the embed on "Auto-detect size": it only works for Unity.

## Auto-merge
Pushing a `claude/*` branch is enough: `build` runs on the push, and when it passes `.github/workflows/automerge.yml` merges the branch's PR, or opens one itself, or (if Actions may not open PRs) merges the branch into main directly. Then the main build ships to itch.io. A sweep every 15 minutes starts the build of recent `claude/*` branches that have neither a PR nor a build. Open the branch as a draft PR, or label its PR `hold`, to stop it shipping.
