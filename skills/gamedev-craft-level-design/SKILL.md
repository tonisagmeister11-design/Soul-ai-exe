---
name: gamedev-craft-level-design
description: "Build or improve level layouts, navigation, landmarks, spatial readability and placement of scenery in authored or procedural game spaces."
---

# Make decisions readable in space

Identify the route the player believes they are taking. Distinguish intentional uncertainty from confusion about whether a path exists.

**New space.** Sketch a graph of entry, decisions, goals, shortcuts, optional branches and return paths. Mark what the player can know at each choice. Block out the longest uncertain stretch at gameplay scale before decorating.

**Existing space.** Replay a failed route using the same camera, progression state and seed. Stop just before the wrong turn. Record visible exits, where attention goes first and which cue competes with the intended destination. Check the reverse approach too.

## Build it

The starting points below come from released games. Treat each number as a default to tune against your own measurements, not a target.

- **Layout as data.** Let one layout drive blockout, collision, spawns, lights, checkpoints and help zones. Validate it on load, such as every tile belonging to a room and every door connecting. Apply art-pass corrections after generation rather than editing the output.
- **If it looks solid, it is solid.** Grow the walkable surface with the visible mesh. Keep tall objects off the camera side of a path, and show a silhouette of the player through cover.
- **Room to move.** Run a distance transform over walkable ground minus props and require a clearance of at least half the body width plus a margin, since the transform measures distance to the nearest obstacle.
- **Prove the way and the lock.** Where a gap or wall requires an ability, search the player's other moves for a way past it. Decide whether each bypass is a fault or a shortcut worth keeping, and check that a kept one cannot strand the player. Then replay the intended way with imprecise input, as described in gamedev-craft-playtesting if installed. If small timing errors fail too often, move the landing or widen the ledge before changing how the character moves.
- **Show both ends of a choice.** Where the game controls the camera, widen or shift it at a jump or fork wider than the view, so the player can see where each way lands. Move it gently, and less with reduced motion. Leave the view alone where not knowing is part of the choice.
- **A readable way on.** Give each area a landmark. In a linear action level, one exit per area and no forced return through cleared ground kept players moving. Keep optional branches and secrets where the design wants them. Make a marker for an open objective available on demand and after a stretch without progress. A player who got lost and found no marker quit.
- **Pacing.** Aim for the first meaningful challenge within about a minute and something to do every few seconds, adjusted to the genre.

When asked to implement, make the smallest change that works and add these deterministic cases as automated tests if the project has a test runner: a marker can be shown whenever an objective is open, the clearance check passes, every required route connects and no gate meant to be strict can be passed without its ability. Then run the checks in the last section and return the change with its evidence.

## Change the smallest misleading cue

- Give important places distinct silhouettes, materials, sounds or names. A recurring landmark can orient a player even when the direct path bends. Check whether it stays visible after camera rotation or zoom.
- At a fork, distinguish progression, optional exploration and locked routes using consistent information. Preserve secrets and legitimate route choices. For a non-spatial map, use stable labels, connection styles and state changes.
- Ground solid-looking props in the supporting surface. Check gaps, contact shadows, depth sorting and silhouettes that make a decoration look traversable. Recheck under different lighting and detail levels.
- For generated maps, validate connectivity under the actual ability and key rules. Explore reachable states of location plus inventory when a route can consume keys. Save failing seeds and test a different seed after the fix.

## Review

Return a route sketch or annotated decision point. Compare first wrong turns and time to recover under equivalent conditions. Walk the intended route, backtrack, take a detour and revisit after a state change. A successful pathfinding query proves connectivity only. Report navigability by a person separately.
