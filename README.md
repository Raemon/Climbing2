# Chalkline

A parkour and climbing game for the browser, built with Three.js. Climb a mountain temple, one hand at a time, and ring the bell at the top. Every tower is new; the ruins, a course made by hand, are there too.

Each tower has a name of two words, shown on the title screen. Type a friend's name to climb the same tower, or open the page with `#tower-amber-crane` at the end of the address. `#ruins` opens the ruins.

## Play

| | |
|---|---|
| Move / look | `W` `A` `S` `D` / mouse, trackpad or arrow keys |
| Left hand / right hand | Left click / right click. A click grips and stays; click again to move that hand |
| Jump, leap, pull over a ledge | `Space` |
| Slide, let go | `Ctrl` |
| Third person | `V` |

Gamepads (triggers are the hands) and touch screens work too.

## Run it locally

There is no build step. Serve the folder with any static server, for example `npm start`.

`npm install && npm test` sends a bot up the ruins and up eight towers, from the first step to the bell, using only player inputs. `node test/route.mjs towers 30` tries thirty more. It fails if any section cannot be finished, if an arm stretches past human reach, if a hand floats off its hold, if a drawn pit is not really open, or if a named tower has changed. A second check poses the drawn hand on every kind of brick hold and fails a kind whose skin typically sinks over 10 mm into the stone.

## How it works

| File | What it does |
|---|---|
| `src/player.js` | Movement and climbing simulation, free of rendering. The chest hangs from arms of human length and stands on two feet that look for edges |
| `src/pose.js` | Turns the simulation into a full body: spine, shoulder blades, arms, legs, fingers, and how hard each muscle works |
| `src/grip.js` | How a hand takes a hold: places fingertips on the real surface and finds a palm, wrist and elbow that clear the stone |
| `src/body.js` | Loads and smooths the climber mesh; skin, cloth, veins and muscle contraction |
| `src/brickwall.js` | Lays each brick, then reads the holds off the result |
| `src/reach.js` | The climber's measurements, and the one test of whether a hand can get to a hold |
| `src/world.js` | The registry of solids and holds, and how each kind of hold is graded for grip and stamina |
| `src/level.js` | Picks the course and the seed |
| `src/tower.js` | Lays out a temple tower from its name, checking each climb against the climber's reach and stamina |
| `src/temple.js`, `src/mason.js` | What the tower looks like, and the stone-by-stone modelling it is made with |
| `src/ruins.js` | The ruins and their scenery |
| `src/kit.js` | Rock, columns, cloth, pines and grass that both courses share |
| `src/gfx.js` | Sky, clouds, rock, shadows and post-processing |
| `src/audio.js` | Synthesised sound |
| `src/noise.js`, `src/maths.js`, `src/store.js` | Seeded randomness that every named tower depends on, small shared maths, and saved settings and runs |
| `src/main.js` | Input, camera, HUD and the frame loop |
| `tools/climber/` | Python scripts that baked `assets/`. They need the MakeHuman source data, which is not included |

## Credits

The climber's mesh, rig, muscle shapes and skin are derived from [MakeHuman](http://www.makehumancommunity.org) assets, released under CC0 1.0 by Data Collection AB, Joel Palmius and Jonas Hauquier. Rendering uses [Three.js](https://threejs.org) (MIT).
