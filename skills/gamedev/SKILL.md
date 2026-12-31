---
name: gamedev
description: Improves how a game looks, moves, sounds, plays and runs - lighting, materials, worlds, weapons, 2D and pixel art, animation, game feel, level and puzzle design, sound, game UI, and fps, GPU, CPU, memory and loading. Use when the user says a game looks blocky, flat, plastic, empty, cheap or "AI made", feels stiff or floaty, plays boring, stutters, has low fps or overheats the GPU, or asks to polish, enhance or optimize a game. Also for building a new world, level, object or weapon, for graphics levels (low to extreme), a graphics settings menu, and DLSS, FSR or XeSS. Unity, Unreal, Godot and own engines. Not for plain gameplay code, bug fixes, engine installation, build errors or non-game apps.
---

# Gamedev

Improve what is there. Keep the design, story and layout unless the user asks for a change.

## Ask only what matters

Read the project, the request and the machine first. Ask only when the answer changes the work and cannot be found there: at most three questions, once, with choices.

| Request | Ask |
|---|---|
| improve something that exists | nothing; start. Only if two readings lead to different work, ask that one thing |
| "build me a world / level" | kind (open world, FPS level, block world, dungeon, other), graphics level (low, mid, high, extreme), target machine if it is not this one |
| "make a gun / car / room" | style (realistic, stylised) and a reference picture, if neither is clear |
| the user is unhappy with a result | which part is wrong, and a reference picture of how it should look. Do not guess a second time |

With a reference picture: follow `references/objects.md`, and compare side by side before showing the result.

## Loop

1. **See it.** Run the real build and take pictures from fixed cameras, or play the part. Never judge from code alone. If the game cannot run here, ask the user for screenshots or a clip and for frame times; without them, mark every result **unverified**. Set the **frame limit** (below) before the first change.
2. **Name the fault** in plain words ("the wall has one flat colour", "the player only presses E"), then find the matching technique in the reference file. If `references/recipes.md` has the complaint, start from its values.
3. **Pick the smallest change with the largest effect.** Order for looks: light, then materials, then shapes, then dressing, then post-processing. Order for speed: measure, then the largest cost first.
   Before any work on light, answer **does the light or the room change while playing?** No: **bake** it, at every graphics level. Yes: live bounce. See "Baked or live" in `references/graphics.md`.
4. **Change one thing.** Keep a switch or the old build so both can be compared.
5. **Prove it.** Same cameras, before and after; frame time in ms at the same places, and the bake time if light was baked. No gain: remove the change and write down that it failed. Over the frame limit: it does not stay as it is.
6. **Optimize.** Always, also after pure graphics work: run the pass in `references/optimization.md` and report triangles, draw calls and ms before and after.
   Then look at the picture once more with the **hard eye** list in `references/graphics.md`, as someone who wants to find a fault. Fix what it finds before showing the result.
7. **Regression round.** Play through or run the tests; look for new faults next to the change (floating objects, clipping, blocked paths, unreadable text).
8. **Log** the decision, the reason and the measured number in the decision file of the project.

## Frame limit

The frame time is a limit, not only a number in the report.

- **Set it first.** Take the target machine and frame rate from the project or the request. Nothing there: 60 fps, so 16.7 ms, on this machine; for a chosen graphics level the line "Frame time to stay under" in `references/quality-levels.md`. Say which limit was used, do not ask for it.
- **Two numbers have to fit:** the median stays 10 % under the limit, the slowest 1 % under the limit itself. A median alone hides a stutter. A single hitch can be another program: capture again before blaming the change.
- **A change that goes over it does not stay as it is.** Optimize the change and measure again. Still over: put in a cheaper version, or take it out. Tell the user both prices, for example "the full version costs 9 ms and breaks the limit, this one costs 3 ms and has no mirror".
- **Already over it before the first change:** make the game faster first. Until it is under, no change may add time.
- Only the user can raise the limit. An effect they want anyway goes into a higher level or an option, switched off by default.
- Leave room: measure in the heaviest place, not in an empty corner. The limit is only proven on the machine that was measured; for any other one say that it is not checked.

## Capture and compare

| Engine | Fixed cameras |
|---|---|
| Unity | `scripts/unity/FixedShots.cs` |
| Godot 4 | `scripts/godot/fixed_shots.gd` |
| Unreal | `BugItGo` and `HighResShot`, see Unreal notes in `references/optimization.md` |
| own engine | add a command-line switch that sets the camera and saves a PNG |

Usage is at the top of each script; one `shots.json` has the same keys in Unity and Godot (positions differ: Unity looks along +Z, Godot along -Z). Capture into `shots/before`, change, capture into `shots/after`, then `python scripts/compare.py shots/before shots/after shots/compare` (needs Pillow). With `--limit 16.7` it checks both numbers of the frame limit, names every shot that is over and ends with exit code 1. Look at the pictures; the numbers only say how much changed. Animation, particles and random spawns differ between runs, so compare two unchanged runs first to know the noise.

## Which reference to read

| Complaint or request | Read |
|---|---|
| exact start values for a common complaint (flat outdoor scene, sun rays, static or changing room, weapon, lake, slow forest, reload, axe or melee swing, jump, pixel art) | `references/recipes.md`, with the reference of that area |
| blocky, flat, plastic, empty, unrealistic, bad light, ugly faces or cloth, cheap or "AI made" | `references/graphics.md` |
| "higher graphics", a level (low to extreme), settings menu | `references/quality-levels.md` |
| new world, terrain, level, block world, city | `references/worlds.md` |
| object, weapon, hands, work from a reference picture | `references/objects.md` |
| sprites, tiles, pixel art, any 2D look | `references/graphics-2d.md` |
| stiff or floaty motion, reload, attack, walk, idle | `references/animation.md` |
| mixed style, weak colour or composition, ugly menus, HUD, fonts | `references/art-direction.md` |
| boring, confusing, only reading, no goal, bad puzzles, weak horror, weak combat, unfair difficulty, bad touch controls, poor UI | `references/design.md` |
| no sound, cheap or wrong sound, ambience, weapon and step sounds, mix | `references/sound.md` |
| low fps, stutter, heat, memory, long loading, big build, low-end support | `references/optimization.md` |

Several complaints: fix wrong things first (bugs, blocked progress), then clarity, then looks, then speed. Measure speed again after the looks are done.

## Rules

- Ask before changing story, layout or art direction. Lighting, materials and dressing are free.
- "Optimize without loss" means: remove only work that cannot be seen. Lowering resolution, distance, texture size or an effect is a quality setting, and it belongs in a preset or an option, never silently in the highest one.
- Tell the user real numbers, also when the gain is small. Promise a range only after a trial.
- Realistic rooms and props: take a **scanned CC0 model** first and build by code only what cannot be found. See "Scan or build" in `references/objects.md`.
- Assets: use only files whose licence allows it (CC0, CC-BY with credit, OFL, bought). Never take assets out of other games. Record the source and licence of each file.
- Sound: real recordings only. Never generate noise, beeps or synthetic clicks as game sounds. If no recording fits, leave it out and say so.
- Text inside the world (signs, letters, notes) has to look as if a person of that place and time made it: matching hand, paper, wear, spelling and reason to exist.
- Do not stack effects to hide weak basics. Bloom, grain and fog over flat materials look worse.
- Look up engine calls in the documentation of the installed version; render pipeline APIs change often.

## Report

Give: what was wrong, what changed, picture or number before and after, what was tried and dropped, what still needs a human (sound, feel, taste).

Be honest: never call a result the best possible or fully optimised. Say what was not checked (other hardware, long play, other scenes) and where more could be gained. If the look is not what the user had in mind, ask for a reference picture of that style.
