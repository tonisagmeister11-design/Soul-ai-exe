---
name: gamedev-craft-visual-readability
description: "Build or review game lighting, bloom, color meanings, environment effects, visual hierarchy, HUD scale and visual accessibility options, or compare alternative HUD or art treatments at actual play scale."
---

# Protect what the player needs to see

**New scene.** Name the first two things players must recognize and one thing they may discover slowly. Establish the camera, viewing distance and target display. Start with simple values and silhouettes. Add material and lighting complexity only while those priorities survive.

**Existing scene.** Capture a failure at normal scale with the interface present. Hold pose, camera, time, seed and exposure stable for diagnosis. Inspect the background, geometry, effects and final composite separately. Compare the actual display path again with normal exposure enabled.

## Build it

The starting points below come from released games. Treat each number as a default to tune against your own measurements, not a target.

- **One meaning per color.** Reserve a danger color and an objective color and use them for nothing else. Tell reward tiers apart within one hue family by size, light height and sound. Draw danger marks above effects and below characters.
- **Exposure and bloom.** In an HDR pipeline, start from neutral tone mapping at exposure 1.0 and a high bloom threshold, about 0.88. Make glow on purpose with emissive values above one, since a low threshold washed out pale art.
- **Edges and hazards.** Rim-light upward edges, brighten what must be tracked, such as enemy eyes, and give hazards their own surface treatment.
- **Interface scale.** Offer one HUD scale, about 70% to 130%, and stop text shrinking below its size in a small window. Measure the boxes of the HUD, prompts, cards and menus at several window sizes and the largest text, and fail when two that are shown together overlap without being meant to, or one leaves the screen.
- **Access options.** Put them in one group and offer it before the first session. Start with text size, captions, clear markers, fewer flashes and press instead of hold, except where the length of the hold is the choice. Keep flashing at or below three a second for everyone. The option reduces it further. Clear markers tell ground, danger, rewards and the player apart by shape and brightness, never by color alone. Take first values from the system's reduced-motion and contrast settings where available, and let the player's choice win. Store them apart from the save, so damage to one cannot reset the other.
- **Contrast in real places.** Measure essential objects against what is behind them in many places and lighting states, and aim for at least 3:1. In one game a pickup failed in about half of the measured places until it was made brighter and given a thin dark edge.

When asked to implement, make the smallest change that works and add these deterministic cases as automated tests if the project has a test runner: reserved colors appear only in their role, a captured busy frame still shows each danger mark above effects, and no interface boxes overlap unintentionally at the supported sizes. Then run the checks in the last section and return the change with its evidence.

## Choose a treatment

- If a dark scene loses boundaries, separate foreground and background locally through value, edge light, shape or negative space. Preserve intended ambiguity elsewhere. Check what happens when the player moves behind the brightest region.
- When bloom spreads over a target, compare the emissive source, extraction threshold, blur radius and tone mapping. Adjust the responsible stage. In a palette-based renderer, manage halo area and color steps directly.
- For legibility choices, place two or three alternatives on the same captured event. Vary one property at a time. Test crowded numbers, overlap, localization and motion at the smallest supported size.
- For a costly effect, identify the perceptual feature worth keeping. Study relevant techniques and their assumptions. Compare the cheapest approximation against the intended look, including motion artifacts and fallback quality. A static painted sky and a traversable cloud have different requirements.

## Decide with evidence

Ask which object is actionable, where a safe edge ends or what value changed. Compare reading errors or recognition time alongside frame cost. Check grayscale, bright and dark backdrops and quality extremes. Return matched examples, the trade-off and any judgment still awaiting a viewer.
