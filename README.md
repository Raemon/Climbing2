# Chalkline

A parkour and climbing game for the browser, built with Three.js. Run the ruins, then climb them one hand at a time and ring the bell above the clouds.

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

`npm install && npm test` sends a bot up the whole course using only player inputs. It fails if any section cannot be finished, if an arm stretches past human reach, or if a hand floats off its hold. A second check poses the drawn hand on every kind of hold and fails if skin sinks into the stone.

## How it works

| File | What it does |
|---|---|
| `src/player.js` | Movement and climbing simulation, free of rendering. The chest hangs from arms of human length and stands on two feet that look for edges |
| `src/pose.js` | Turns the simulation into a full body: spine, shoulder blades, arms, legs, fingers, and how hard each muscle works |
| `src/grip.js` | How a hand takes a hold: places fingertips on the real surface and finds a palm, wrist and elbow that clear the stone |
| `src/body.js` | Loads and smooths the climber mesh; skin, cloth, veins and muscle contraction |
| `src/brickwall.js` | Lays each brick, then reads the holds off the result |
| `src/world.js` | The registry of solids and holds, and how each kind of hold is graded for grip and stamina |
| `src/level.js` | The course and its scenery |
| `src/gfx.js` | Sky, clouds, rock, shadows and post-processing |
| `src/audio.js` | Synthesised sound |
| `src/main.js` | Input, camera, HUD and the frame loop |
| `tools/climber/` | Python scripts that baked `assets/`. They need the MakeHuman source data, which is not included |

## Credits

The climber's mesh, rig, muscle shapes and skin are derived from [MakeHuman](http://www.makehumancommunity.org) assets, released under CC0 1.0 by Data Collection AB, Joel Palmius and Jonas Hauquier. Rendering uses [Three.js](https://threejs.org) (MIT).
