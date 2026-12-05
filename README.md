# The Overgrown City

A small metroidvania slice in high-detail procedural pixel art, in **one self-contained HTML file** (about 300 KB, no assets, no libraries, no network).

A small explorer descends into the ruins of an ancient city swallowed by jungle, finds a relic that grants a grapple, and later a plume that grants a double jump, then uses them to reach the places that were out of reach before.

![Trailer](media/poster.png)

[Watch the trailer (MP4, 48 s)](media/trailer.mp4)

## Play

Play it online at **https://shubhu121.github.io/the-overgrown-city/**, or open `output/the-overgrown-city.html` in a desktop browser (Chrome, Edge or Firefox). Everything is drawn and synthesized in code.

| Key | Action |
| --- | --- |
| A / D or arrow keys | Move |
| Space or W | Jump (hold for height); jump at a wall to wall-jump |
| J | Strike with the staff |
| K | Grapple (once the relic is found); aim with the direction keys, W / S reel |
| M or Tab | Map |
| N | Sound on / off |
| P or Esc | Pause |

A gamepad works too (left stick or d-pad, A jump, X strike, B / RB grapple, Start map, Y sound).

The page starts in an attract mode; any key starts a real game. The how-to card and the control strip along the bottom explain the keys on screen.

## What is in it

- **Pixel art drawn in code**: a 480x270 framebuffer scaled by whole numbers, a 40-colour palette, a time-of-day lookup table (day, dusk, night, dawn, lightning), ordered dithering, stepped light pools with dithered halos.
- **Parallax**: sky, far ridges (80% haze), mid hills (30%), near trees (4%), the world, and foreground silhouettes.
- **Procedural animation**: travelling-wave foliage, verlet scarf, cloak, banners and vines, IK legs on the creatures, water reflections with per-row whole-pixel shifts.
- **Twenty connected rooms**: canopy, overgrown terraces, root tunnels, flooded halls, a crystal cavern with a mini-boss, and a sunken temple.
- **Metroidvania gating**: the grapple and the double jump open shortcuts, secret rooms and eight relic shards.
- **Sound**: Web Audio only. Rain, birds, insects, drips, footsteps, effects, and a generative score of marimba, flute and pads that changes by area.

## Project layout

```
output/the-overgrown-city.html   the playable build (generated)
src/oc/00_shell.html             page shell
src/oc/01_core.js                constants, seeded RNG, palette and LUT, framebuffer, pixel font
src/oc/02_audio.js               procedural audio engine
src/oc/03_input.js               keyboard, gamepad, test injection
src/oc/04_world.js               tile grid, the twenty rooms, collision
src/oc/05_art.js                 tiles, back walls, sprites
src/oc/05b_bg.js                 sky and parallax layers
src/oc/05c_world_draw.js         world rendering
src/oc/06_fx.js                  particles, lights, shake, verlet chains
src/oc/07_player.js              the explorer
src/oc/08_entities.js            creatures, items, gates, ropes, waterfalls
src/oc/09_ui.js                  HUD, map, how-to card, attract mode
src/oc/10_check.js               load-time level checks
src/oc/11_main.js                fixed-step loop, render pipeline, test hooks
tools/build.js                   concatenates the modules into the single HTML file
tools/run_checks.js              runs the level checks in Node
tools/mech.js                    scripted-input mechanics tests (headless Chromium)
tools/final.js                   frame cost, audio signal, determinism
tools/trailer.js                 records the trailer (frames to ffmpeg, soundtrack in real time)
media/                           trailer, poster, screenshots
```

## Build and test

```
node tools/build.js          # writes output/the-overgrown-city.html
node tools/run_checks.js     # every section, gap, ledge and spawn against the movement constants
node tools/mech.js           # scripted input against the real simulation (needs Playwright)
node tools/final.js          # performance, audio and determinism checks (needs Playwright)
```

At load the game checks every declared section and spawn against the movement constants and logs one line per item to the console (`[check] ...`).

Useful URL options: `?seed=2` (default 1), `?play=1` (skip attract mode), `?room=R02&x=10&y=11` (start in a room), `?manual=1` (tests drive the sim through `window.__game.step(n)`).

## Notes

- GitHub Pages serves this repository from the root of `main`: `index.html` redirects to `output/the-overgrown-city.html`.
- The brief asked for M on both the map and mute. M and Tab open the map; N toggles sound.
- The movement numbers live at the top of `src/oc/01_core.js` and `src/oc/04_world.js`.

## License

MIT. See [LICENSE](LICENSE).
