# Kettle Cats: module contract

Read `GAME.md` first. This file is the contract between modules so they can be built in parallel. Change it together with the code.

## Files
| file | owner | what |
|---|---|---|
| `game/js/data.js` | rules | all content and tuning numbers, `fmt`, `fmtTime`, `FACING`, `mustFlip` |
| `game/js/logic.js` | rules | `Game`: pure rules, runnable in Node, no DOM, no `Math.random` |
| `game/js/bot.js` | rules | `Bot`: the playtest bot (Node and browser) |
| `tests/playtest.mjs` | rules | rule checks + bot pacing checks |
| `game/js/scene.js` | scene | the canvas: rooms, cats, stations, decor, bird, effects, hit testing |
| `game/js/sprites.js` | scene | sprite loading and coat tinting (shared with the UI for portraits) |
| `game/js/rooms.js`, `game/js/props.js`, `game/js/paint.js` | scene | the 4 rooms, sky, water, weather and room layouts; the 12 station props; soft-clay drawing helpers |
| `tools/scene_preview.html`, `tools/scene_preview.mjs` | scene | screenshots of every room in several states (`build/scene-preview/`), not part of verify |
| `game/js/audio.js` | audio | Web Audio synth: sound effects and music, no files |
| `game/index.html`, `game/css/style.css`, `game/js/main.js`, `game/js/ui.js`, `game/js/save.js` | ui | page, panels, modals, saving, wiring |
| `tests/smoke.mjs` | ui | the bot plays through the real page in Chromium |
| `tools/cover.html`, `itch/*` | ship | cover and store page |

## Game (logic.js)
`new Game(seed)`; `Game.fromJSON(obj)`; `g.toJSON()`.

Fields (read-only for others): `time` (s played), `coins`, `hearts`, `lifetimeCoins`, `rooms` (number open, 1..4), `stations[id] = { level, prog }` (prog 0..1 of the current dish), `cats = [{ id, station|null, pets, hat|null, purr (s left), cd (s left before it can be petted again) }]`, `door` (cat ids waiting, `door[0]` is next), `decor` (ids bought), `hats` (`{ hatId: catId|null }` owned), `bird.active` (`{ ttl, dir: 1 right / -1 left, y: 0..1 } | null`), `party` (s left of the tea party), `festival` (bool), `stats`.

Time: `step(dt)` (any dt; long ones are cut into 1 s pieces). Events pile up in `g.events`; consumers call `g.drain()` once per frame and pass the list to scene, audio and ui.

Actions (return true/false): `pet(catId)` (false while the cat rests: `cd > 0`), `build(stationId)`, `upgrade(stationId, n)` (n = 1, 10 or `'max'`), `adopt()`, `assign(catId, stationId|null)` (swaps with a cat already there), `unlockRoom(i)` (only the next room; it comes with its first station built, see below), `buyDecor(id)`, `buyHat(id)`, `wearHat(hatId, catId|null)` (false when nothing changes), `catchBird()` (returns `{kind, amount}` or null). Unknown ids are refused (false), never thrown.

Petting: a petted cat purrs for `RULES.purrTime` s (its station x2), then naps; it can be petted again after `RULES.petCooldown` s (`cd` counts down; `purr === 0 && cd > 0` means napping, show it). Each pet gives 1 heart and counts toward friendship (`RULES.friendLevels`).

Stations: `STATIONS[].cost` is the build cost; upgrades cost `upBase` (or `cost`) x 1.15^level. A station with `cost: 0` (tea, croissant, fish, dango) is never built by hand: tea is there from the start and the others come with their room (`unlockRoom` emits `room` then `build`). The UI shows them as part of the room, not with a Build button.

Queries: `rate(boosts = true)` coins/s, `stationBase(id, level?)` (coins/s of a station at a level with a x1 cat, Cozy included, no boosts), `stationInfo(id)` → `{ def, level, built, cat, working, purring, dishTime, dishValue, rate, prog, speed, nextMilestone }`, `upgradeCost(id, n)` → `{ n, cost }`, `canUpgrade`, `canBuild`, `buildCost`, `adoptCost()`, `canAdopt()`, `nextAtDoor()`, `roomCost(i)`, `canUnlockRoom(i)`, `canBuyDecor(id)`, `canBuyHat(id)`, `cozy()`, `cozyMult()`, `catMult(cat, stationId)`, `catOn(stationId)`, `cat(id)`, `goal()` → `{ kind, text, have, need }`, `applyOffline(seconds)` → `{ seconds, capped, coins, hearts }` (applies it).
Helpers exported: `friendLevel(pets)`, `milestonesReached(level)`, `nextMilestone(level)`, `levelsCost`.

Events (`type` and fields):
- `dish {station, coins, count}`: a station finished dishes.
- `pet {cat, hearts, station}`, `friend {cat, level}`, `purrHeart {cat}` (idle heart from a cat).
- `upgrade {station, level, count}`, `milestone {station, level, speed}`, `build {station}`.
- `adopt {cat}`, `assign {cat, station, swapped}`, `room {room}`.
- `decor {item, room}`, `hat {hat}`, `wear {hat, cat}`.
- `bird {dir}`, `birdGone`, `gift {kind: coins|hearts|party, amount}`, `partyEnd`, `festival`.

## Bot (bot.js)
`new Bot({ seed, attentive = true })`. `bot.decide(game)` returns one action or null; call it repeatedly until null. It keeps a human clock on `game.time` (one pet every 1.5 to 2 s at most, 0.8 s to switch rooms, 0.8 to 2.5 s to react to the bird), so it needs the game time to move between calls. Actions:
`{type:'pet', cat, room}` (room = the room index the cat works in: view it, then click the cat), `{type:'bird'}`, `{type:'room', room}`, `{type:'build', station}`, `{type:'upgrade', station, n}`, `{type:'adopt'}`, `{type:'assign', cat, station}`, `{type:'decor', item}`, `{type:'buyHat', hat}`, `{type:'wear', hat, cat}`.
`applyAction(game, action)` (exported) does it on a Game directly (Node playtest). An attentive bot pets and catches birds; a hands-off one does not. `upgrade` actions use n = 1 or 10. A `build` is often followed by an `adopt` (the new station needs a cat). The bot only pets cats on stations.

## Sprites (sprites.js)
`await loadSprites()` → `sprites` with `sprites.img[id]` (HTMLImageElement or canvas) for every file in `assets/sprites/`, plus `sprites.coat[coatId]` (a canvas of the tinted cat, same size as its base) and `sprites.portrait(coatId)` → data URL (for `<img>` in the UI). Tinting is per pixel (works in every browser; no `ctx.filter`).
`drawSprite(ctx, img, spriteId, x, y, w, h, want)` draws into the box (x, y top-left, w, h) and mirrors it when `mustFlip(FACING[spriteId], want)`; `spriteId` may also be a coat id (coats use the facing of their base sprite, `COATS[c].base`). Leave `want` out to draw as is.
Also exported: `SPRITE_IDS` (every PNG in `assets/sprites/`), `facingOf(spriteOrCoatId)`, `CAT_GEO` (head, eye and feet points in the 256 px cat frame). `sprites.loaf[coatId]` is the napping cat (legs tucked, tail curled, eye closed). Both cat PNGs look left.

## Scene (scene.js)
`new Scene(canvas, sprites)`; logical size `W = 640`, `H = 360`; drawn crisp at `devicePixelRatio` (smoothing on).
- `scene.resize(cssWidth, cssHeight)` sets the backing store.
- `scene.view` = room index on view; `scene.setView(i)`.
- `scene.update(dt, game)` animates; `scene.draw(game)` draws the room on view.
- `scene.handle(events, game)` reacts to events (floating coins, hearts, pops, bird, banners for milestones are the UI's).
- `scene.hit(x, y, game)` with canvas CSS pixel coords → `{ type: 'cat', cat } | { type: 'bird' } | { type: 'station', station } | null`.
- `scene.catPoint(catId, game)` / `scene.birdPoint(game)` → `{ x, y }` in canvas CSS pixels or null (not on view). Used by the smoke test to click.
- Stations sit at 3 spots per room; a cat stands beside its station facing it; lounging cats nap on the room's floor or decor; decor slots 0..3 per room; the bird crosses the whole canvas (whatever room is on view) in `RULES.birdStay` seconds.
- Day and night from `game.time` (`THEME.dayLength`); rain now and then (cosmetic, seeded from time).
- The scene keeps 16:9: a canvas of another shape is letterboxed (centred), and `hit`/`catPoint` account for it. Room layers are cached per device scale; the evening is a multiply tint over the room (not the sky through a window).
- Events used: `dish` (dish pop, cat hop, floating "+coins", merged per station), `pet`, `friend`, `purrHeart`, `upgrade`, `milestone`, `build`, `adopt`, `assign`, `decor`, `wear`, `room`, `gift` (burst where the bird was), `festival`. The bird, tea party (`game.party`), festival (`game.festival`) and purring (`cat.purr`) are drawn from the game state.

## Audio (audio.js)
`import { audio } from './audio.js'`. `audio.unlock()` on the first pointerdown/keydown (creates/resumes the AudioContext and builds noise buffers, so the first sound has no delay). `audio.play(name, opts)` schedules at `ctx.currentTime` right away. `audio.handle(events)` maps game events to sounds (throttles dish pops). `audio.setMuted(b)`, `audio.muted`, `audio.setVolume(0..1)`, `audio.music(on)`; settings saved in localStorage `kettle-cats.audio`.
Names: `click`, `pet` (purr + mrrp), `coin` (opts.big), `upgrade`, `milestone`, `build`, `adopt`, `room`, `decor`, `hat`, `bird`, `gift`, `party`, `festival`, `error`.

## UI (index.html, main.js, ui.js, ui-kit.js, ui-modals.js, save.js)
- `main.js`: boot (sprites, fonts and the save load in parallel), the loop (`game.step(dt)` with real dt capped at 0.25 s, paused while the tab is hidden; coming back after over 60 s applies offline earnings), input (canvas → `scene.hit`; keys 1-4 and M), `flush()` = `game.drain()` → `scene.handle`, `audio.handle`, `ui.handle` (also opens the festival card), and `window.__pw`.
- `ui.js` (`UI`): top bar, room pills, the side panel (Stations / Cats / Decor / Hats tabs), goal line. `ui.render(dt, force)`: numbers and dish bars every frame (text set only when it changes), panels at ~8 Hz; a panel's DOM is rebuilt only when its structure key changes (and never while one of its `<select>` is focused). `ui.handle(events, game)`: notices and bumps.
- Layout (1280x720): a slim top bar (brand, coins with coins/s beneath, hearts, the tea party chip while one runs; a tiny saved icon, sound and settings icon buttons). Left: room pills, the scene (as big as fits, about 870 px wide), the goal line. Right: one side panel (348 px) lined up with the scene, tabs above it and a one-line hint below. `main.js` `fit()` sizes the scene and the panel. Under 1000 px wide everything stacks (scene first, then the panel) and the page scrolls.
- `ui-kit.js`: DOM helpers, notices, tooltips (`data-tip`, HTML allowed). Notices (`toast`, `banner`) are one small pill at the top edge of the scene (`#toasts` inside `#stageWrap`); a new one replaces the one showing. `ui-modals.js`: title, away, settings, festival cards and a modal queue.
- Portraits in the UI face right (CSS `.flip` when `mustFlip(FACING[COATS[coat].base], 'right')`).
Selectors the smoke test uses (keep them):
- title modal: `[data-act="start"]` (Continue or Start), `[data-act="new"]`.
- room tabs: `[data-act="view"][data-room="i"]`; unlock: `[data-act="room"][data-room="i"]`.
- stations tab `[data-tab="stations"]` (open by default; the stations shown are those of the room on view): `[data-act="build"][data-station=id]`, `[data-act="upgrade"][data-station=id]` (buys at the current multiplier), multiplier toggle `[data-act="mult"][data-mult="1|10|max"]`.
- cats tab `[data-tab="cats"]`: `[data-act="adopt"]`, assign: `select[data-assign=catId]` (value station id or ''), pet buttons are on the canvas only.
- decor tab `[data-tab="decor"]`: `[data-act="decor"][data-item=id]`.
- hats tab `[data-tab="hats"]`: `[data-act="buy-hat"][data-hat=id]`, `select[data-wear=hatId]` (value cat id or '').
- canvas `#scene`; away modal close `[data-act="close"]`; festival modal `#modal.on.festival`.
`window.__pw = { state, get game(), advance(sec), catPoint(id), birdPoint(), save(), load(), view(i) }`; `state = { phase: 'loading'|'title'|'play', game, view, savedAt, hasSave }`. Side tabs are `button[data-tab]`; settings `[data-act="settings"]`, mute `[data-act="mute"]`. `?manual` stops the real-time clock so the test drives time with `advance`. `?seed=N` fixes the seed of a new game. `?fresh` ignores the saved game.

## Save (save.js)
`game.toJSON()` is a plain copy (safe to keep); it includes the bird in flight. `Game.fromJSON` repairs partial or odd saves (unknown ids dropped, one cat per station, hats and wearers agree) and throws only when the object is not a save at all (no `v`).
Key `kettle-cats.save.v1` in localStorage, mirrored to IndexedDB (`kettle-cats` db, `saves` store) because itch.io pages share one origin and storage can be evicted. Load picks the newer of the two (`savedAt`). Autosave every 5 s, on `visibilitychange` (hidden) and `pagehide`. Save code = base64 of the JSON (copy / paste in settings). On load, offline seconds = now − savedAt → `game.applyOffline` → away modal when over 60 s.
Stored value (both stores, same string): `JSON.stringify({ savedAt: Date.now(), game: game.toJSON() })`; the IndexedDB key is `kettle-cats.save.v1` too. `Saver`: `load()` → `{ savedAt, game } | null` (a broken record falls back to the other store), `save(game)`, `start(getGame)` (autosave; nothing is written before the player presses Continue / Start, so a fresh page never overwrites a good save), `clear()`, `where` (`both | local | idb | memory`, shown in settings), static `exportCode(game)` / `importCode(code)` (throws a friendly message).
