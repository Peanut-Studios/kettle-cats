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

## Look (this game: soft 3D toy diorama, NOT pixel art; z asked for a distinct style per game)
- The play area is a 640x360 logical canvas drawn crisp at the device pixel ratio (smoothing on), scaled to fit. Rooms are drawn in code in a soft-clay style (warm gradients, rounded shapes, soft shadows, light pools); cats, dishes, decor, hats and icons are Microsoft Fluent Emoji 3D PNGs (MIT, `tools/import_art.py`).
- The interface is crisp HTML and CSS: cream and latte "clay" panels with soft shadows and rounded corners, squishy buttons, Baloo 2 for headings and buttons, Quicksand for text, toasts, tooltips, modals, small animations. The quality bar is still the Relic Road artifact.
- Cats face their station: `FACING` in `data.js` says which way each sprite looks, draw with `drawSprite(..., want)` (canvas) or CSS `scaleX(-1)` (UI). Coats are per-pixel tints of the two cat sprites (`COATS` in `data.js`).
- Colors: the `:root` variables in `style.css`, plus `THEME` and each room's `theme` in `data.js`.
- Sound: Web Audio synthesized at the moment of the action (`audio.js`), no audio files, nothing that can lag.
- Every asset not made in this repo gets a line in `CREDITS.md` with its source and license. No asset without a known license.
- `docs/ARCHITECTURE.md` is the contract between modules. Change it together with the code.

## Done means
- `tools/verify.sh` passes: syntax check, the playtest (rules and bot runs), the web build (under 10 MB) and the browser smoke test, where the bot plays a whole run by clicking the real interface with no script errors.
- Look at the screenshots in `build/screens/` before calling a visual change done.
- The playtest bot (`game/js/bot.js`) still plays the real mechanic. When the mechanic changes, update the bot and keep (or add) checks. Never delete a check to get green.
- `itch/cover.png` (630x500) is up to date: run `node tools/cover.mjs` after art changes. The studio PC uploads it to itch.io by itself within 15 minutes of the change reaching `main`, so never ask the person to upload it.
- `itch/embed.json` holds the itch.io embed size (default 1280x720). Keep it matching the game's layout; the studio PC applies it to the itch.io page automatically.
- `itch/page.json` is the itch.io store page: `tagline`, `genre` (action, adventure, puzzle, platformer, shooter, simulation, strategy, survival, rpg, other, ...), up to 10 `tags` (itch.io tag slugs people search, such as `roguelite` or `pixel-art`; not the genre or platform) and `description` (blank lines split paragraphs, `## ` starts a heading, `- ` lines make a list). Write it from `GAME.md` and replace the SAMPLE text. The studio PC applies it automatically.
- Work on a `claude/*` branch and push it. A green build of the branch ships it: `automerge.yml` merges its PR, or opens one itself (or merges the branch straight into main) when none is open, and `main` auto-ships to itch.io. Open a PR when your session can; it is fine if it cannot. Never ask the person to click or merge. To keep a branch from shipping, open it as a draft PR or label its PR `hold`.

## Git
- Small commits with plain messages. PR description: what changed, how it was verified (paste the playtest output).
