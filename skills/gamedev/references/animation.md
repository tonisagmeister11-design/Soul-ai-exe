# Animation

Contents: principles, curves and timing, characters, procedural, weapons and first person, tools, check.
Bold words are the terms to search for together with the engine name.

## Symptom to technique

| Looks | Usual cause | First try |
|---|---|---|
| robotic | linear interpolation, everything starts and stops together | **easing curves**, **overlapping action**, offset parts by a few frames |
| weightless | no wind-up, no settle | **anticipation**, **follow-through**, **overshoot and settle** |
| stiff idle | frozen pose | **breathing idle**, small **additive** motion, **idle variations** |
| feet slide | clip speed differs from move speed | **root motion**, **stride warping**, **foot locking / foot IK** |
| pops between clips | hard switch | **crossfade**, **blend tree / blend space**, **inertialization** |

## Principles

**Squash and stretch**, **anticipation**, **staging**, **pose to pose**, **slow in and slow out**, **arcs**, **secondary action**, **timing and spacing**, **exaggeration**, **appeal**.

## Curves and timing

- **Ease in, ease out**, **cubic Bezier**, **spring-damper**, **critically damped spring**, **smoothstep**.
- Fast out, slower back. Hold the key pose long enough to be read.
- **Animation events** for sound, particles and game logic at the exact frame.

## Characters

- **Animation state machine**, **blend tree**, **animation layers**, **avatar mask**, **additive animation**, **motion matching**, **retargeting**.
- **Inverse kinematics**: **two-bone IK**, **FABRIK**, **CCD**, **look-at**, **hand placement**.
- **Jiggle bones**, **spring bones**, **cloth simulation**, **ragdoll**, **active ragdoll**, **facial blend shapes**, **lip sync (visemes)**.

## Procedural

- **Procedural animation**, **tweening**, **noise-driven sway**, **procedural recoil**, **lean into turns**, **procedural walk cycle**, **vertex animation textures**.

## Weapons and first person

- **Viewmodel** with its own field of view. **Weapon sway**, **weapon bob**, **aim down sights**.
- Reload in beats: tilt to show the part (anticipation), old magazine drops with gravity, hand brings the new one, **hard stop** when seated, slide or bolt **rack**, settle back.
- **Tactical reload** and **empty reload** differ. Ammo changes at the seat event, not at the start. Say when the reload can be cancelled.
- **Weapon inertia**: the gun lags behind the camera and settles (**spring-damper**, mass, stiffness, damping). Drive the gun's target pose with keys, let springs follow it, and let impacts (seat, slide stop, shot) add an **impulse** to the springs.
- Layers: **base pose**, **additive reload layer**, **procedural sway layer**, **breathing**, **recoil spring**, **camera layer**. A layer never overwrites the one below.
- Pivots: turn the gun around the **wrist or grip pivot**, not the model centre. Aiming has its own pivot.
- Hands: **hand IK to a weapon bone**, **left-hand IK target** that can switch parent (gun, magazine, slide), **wrist-priority IK** so that the forearm follows the wrist, **elbow hint / pole target**, **finger pose library** (grip, trigger, magazine, slide, open), **parent constraint / attach socket**.
- **Baked camera motion** in the reload: a kick of one or two degrees at the seat and the slide stop. Give an option to reduce it.
- Details that sell it: **trigger discipline** (finger along the frame), thumb reaches the magazine release, wrist roll towards the magazine well, **magazine lip search** (a small miss, then found), palm push, press-check, cloth and strap follow-through.
- **Ready pose**: turn the gun 15-25 degrees and roll it a little, so that its side is visible. Seen straight from behind, any pistol is an unreadable block; an open slide makes it worse. Keep the second hand from covering it.
- **Recoil**: kick back and up in one or two frames, spring back; camera kick smaller than weapon kick. **Muzzle flash**, **shell ejection**, **smoke**.

## Check

Judge from the player's camera, not from a turntable. Play at quarter speed and at full speed. Look for hands passing through parts, parts that teleport or appear, the camera clipping the model, and sounds off their frame.
