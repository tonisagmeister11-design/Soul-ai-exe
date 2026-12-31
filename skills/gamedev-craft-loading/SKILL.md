---
name: gamedev-craft-loading
description: "Build or diagnose game startup, download budgets, first-frame delays, loading indicators, deferred content, loading the next area during play and recovery from failed asset loads."
---

# Make startup observable and recoverable

Define three milestones on the target device. First visible response, first responsive control and first playable state can occur seconds apart.

**New build.** Draw the required dependency chain for the first safe action. Include input bindings, saves, collision and required content. Give the initial screen a tiny dependency set of its own. Unless the whole game is small, defer optional areas, skins and cinematics until there is time to prepare them. Ensure the fastest route cannot outrun streaming.

**Existing build.** Capture cold and warm starts separately. Trace reads or downloads, decode, shader work, scene creation, save migration and waits. Record bytes and time separately. A smaller package may still block on constructing thousands of objects. Start with the longest dependency chain and compare one change at a time.

## Build it

The starting points below come from released games. Treat each number as a default to tune against your own measurements, not a target.

- **First picture without a fetch.** Make the first screen depend on nothing beyond the executable or entry document. In a browser, inline the loading art and font and keep the game script inert until it starts.
- **Byte budgets.** Budget the first playable moment, each later chapter and the total, and measure each with an empty cache. One browser action game set 15 MB for first play, 8 per later chapter and about 50 in total, and still came in over its first-play budget, so measure rather than assume. Compressed geometry, compressed textures and dropping unused maps took one game from 39 MB to 7.6 MB.
- **Choose what waits.** For a small game, loading everything before the title is a fair choice, since nothing waits later. One browser game did so at about 24 MB. Decide by the measured time on a typical player's connection and the memory of the weakest device, not by size alone. For a larger game, load only what first play needs and use the next two points.
- **Behind the title.** Prefetch the rest at low priority over a couple of lanes, smallest first. Stream music. Show a placeholder until a heavy model arrives. Upload textures as they arrive, not on first view, and report a failed load on the title screen.
- **The next area, during play.** Name the assets of the current area and of the areas the player can reach next. Load the missing ones at low priority, and release only what is no longer on that list. Read and decode them off the main thread. Send textures to the GPU in small portions, starting near 4 MB a frame, and send more while a menu covers the game. Retry a failed file after a pause, a limited number of times. If the player arrives first, cover the change until everything they will see, stand on or interact with is ready, and let nothing harm them meanwhile. If a required file still fails, offer a retry or a way back that keeps progress. Compare late frames over several runs of the same route with the computer about equally busy. In one browser game this and a better room change reduced frames over 25 ms from between 35 and 38 a run to 4 on a quiet computer, and to between 5 and 12 on a busy one.
- **Build identity.** Derive the build id from a hash of the code and tell a player on another build. Strip development-only assets and records from the output with an allowlist.

When asked to implement, make the smallest change that works and add these deterministic cases as automated tests if the project has a test runner: every referenced asset is in the build, a script that measures the download from each starting point stays under budget, a missing file shows the failure on the title screen, or a way out when it belongs to a later area, and entering an area early never shows it half loaded. Then run the checks in the last section and return the change with its evidence.

## Make the indicator tell the truth

- For known work, expose completed units with a stable denominator. If phases have different costs, use measured weights. For unknown work, show the current operation and an indeterminate indicator.
- Treat finalization as real work. Yield or split tasks when the platform permits so progress can paint. Declare readiness only when the promised control actually works.
- Distinguish progress from elapsed time. Reset a stall timer on useful work. Offer a bounded retry for recoverable failures, a fallback for optional content and a safe exit for required failures. Keep migrations atomic and ignore late completions from a previous attempt.

## Prove it

Exercise a cold launch, cached restart, delayed dependency, missing required file and retry while the original request is still in flight. Confirm one active scene and one set of input handlers. For offline titles use local fault injection in a disposable build. Report the slow phase, measured milestones, package differences and remaining unknowns.
