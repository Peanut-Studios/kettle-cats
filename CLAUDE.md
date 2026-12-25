# Game repo rules

This repo is one small game made from the studio web template (`MiBingy/web-game-template`). Read `GAME.md` first: it is the design and the scope.

## Scope (jam rules)
- One core mechanic, one screen, a 1 to 3 minute loop. Ship in 2 to 4 days.
- Cut features before cutting polish. If it is not in `GAME.md`, it is out of scope.

## Stack and layout
- Plain JavaScript ES modules, HTML and CSS. No bundler, no framework, no build step: `game/` is the web build.
- `game/index.html` the page, `game/css/style.css` the interface, `game/js/` code, `game/assets/` sprites and fonts, `tests/` the playtest, `tools/` scripts.
- Keep the rules pure and runnable in Node (`data.js`, `logic.js`: no DOM). Drawing lives in `scene.js`, the page in `index.html` and `main.js`. Split `main.js` (for example a `ui.js`) once it grows past ~300 lines.
- `window.__pw` exposes the game for the browser smoke test. Keep it working.

## Look (this game: cozy lofi pixel art; z asked for it on 2026-12-22)
- The room fills the screen: a 320x180 pixel canvas in a 3/4 top-down LPC-style diorama, drawn without smoothing at the largest whole-number scale (4x at 1280x720), the border filled with the room's dark frame colour. Lofi mood: lamplight pools, a window or sky by time of day, rain, a night colour grade, kept calm.
- Real pixel art only (z dislikes script-drawn sprites): LPC packs, Pixelandbeans furniture and CC0 food, cut into `game/assets/pixel/` by `tools/import_pixel_art.py`. Cats are the LPC cats; extra coats are palette swaps. Every source is in `CREDITS.md` (share-alike marked) and `docs/credits/`.
- The interface is crisp HTML and CSS over the scene and stays calm: coin and heart chips, a slim goal pill, one notice at a time, a bottom dock (rooms, Stations, Cats, Decor, Hats) whose sheets slide in, station cards from clicking a station. Jersey 15 (pixel font) for headings and numbers, Quicksand for text. Text is never low-resolution.
- Cats face their station: `FACING` in `data.js` and the room layouts; the playtest checks it. Confirm by eye on screenshots.
- Keep it light on the CPU: the scene draws at 15 fps when calm and 30 when something moves, static layers are cached (`node tools/cpu_check.mjs mute`).
- Sound: Web Audio, made at the moment of the action (`audio.js`), lofi music from buffers rendered once; nothing that can lag. `node tools/audio_check.mjs` checks levels and latency.
- Colors: the `:root` variables in `style.css`, plus each room's palette in `rooms.js`.
- `docs/ARCHITECTURE.md` is the contract between modules. Change it together with the code.

## Done means
- `tools/verify.sh` passes: syntax check, the playtest (rules and bot runs), the web build (under 10 MB) and the browser smoke test, where the bot plays a whole run by clicking the real interface with no script errors.
- Look at the screenshots in `build/screens/` before calling a visual change done.
- The playtest bot (`game/js/bot.js`) still plays the real mechanic. When the mechanic changes, update the bot and keep (or add) checks. Never delete a check to get green.
- `itch/cover.png` (630x500) is up to date: run `node tools/cover.mjs` after art changes. The studio PC uploads it to itch.io by itself within 15 minutes of the change reaching `main`, so never ask the person to upload it.
- `itch/embed.json` holds the itch.io embed size (default 1280x720). Keep it matching the game's layout; the studio PC applies it to the itch.io page automatically.
- `itch/page.json` is the itch.io store page: `tagline`, `genre` (action, adventure, puzzle, platformer, shooter, simulation, strategy, survival, rpg, other, ...), up to 10 `tags` (itch.io tag slugs people search, such as `roguelite` or `pixel-art`; not the genre or platform) and `description` (blank lines split paragraphs, `## ` starts a heading, `- ` lines make a list). Write it from `GAME.md` and replace the SAMPLE text. The studio PC applies it automatically.
- `itch/devlog/YYYY-MM-DD-short-name.md` tells players about an update. Add one in the same change whenever the game is public on itch.io and a player would notice what is new or fixed. Leave it out for internal, docs or store page work and before the game is public. The studio PC publishes it as an itch.io devlog by itself once that build is live, so never post by hand. The file starts with a `---` line, `title: ...`, `type: general` (`major` only for real new content, never for fixes) and another `---` line, then the text (same markup as the `page.json` description, plus `**bold**`). Keep it short and in plain words for players: what changed and what they had complained about. Only claim what this update contains and you have checked, and name known problems that are still open. One file per update; a posted file is never posted again.
- Work on a `claude/*` branch and push it. A green build of the branch ships it: `automerge.yml` merges its PR, or opens one itself (or merges the branch straight into main) when none is open, and `main` auto-ships to itch.io. Open a PR when your session can; it is fine if it cannot. Never ask the person to click or merge. To keep a branch from shipping, open it as a draft PR or label its PR `hold`.

## Git
- Small commits with plain messages. PR description: what changed, how it was verified (paste the playtest output).
