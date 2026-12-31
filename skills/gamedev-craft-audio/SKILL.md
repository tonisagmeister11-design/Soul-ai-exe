---
name: gamedev-craft-audio
description: "Build or tune a game mix, sound tables, buses and ducking, choose music, distinguish warning and reward sounds, write captions, or check audio attribution and streamer credits."
---

# Give each sound a job

**New soundscape.** Map each important event to what a listener should infer, its priority, its duration and a fallback for players who cannot hear it. Decide which layer leads in exploration, dialogue and danger. Silence can be the right response.

**Existing mix.** Reproduce the busiest relevant scene. Log emitted events and actual voice starts with timestamps. Solo the source, then the bus, then the full mix. A perceived double warning might be a second transient in the recording, a duplicate event or a delayed reflection. Fix it at the responsible layer.

## Build it

The starting points below come from released games. Treat each number as a default to tune against your own measurements, not a target.

- **One table per sound.** Record level in dB, pitch variation (about ±5%), maximum concurrent voices and category. Normalize each recorded source first, for example its loudest 400 ms, then set its level in the table. Starting loudness by role: effects −16 LUFS, interface −18, voice −20, music −23 and ambience −28.
- **Buses.** Separate world effects, music and interface. Compress the world effects bus, route music past that compressor rather than through it, and limit the master. Duck by group with hold and release times and a short delay, about 0.12 seconds, so the cause is heard first. Never cut off or duck a warning.
- **Music.** Crossfade with equal power over a few seconds. Restart a loop on a fresh voice over its own tail. Rate-limit signature sounds so they stay special.
- **Layers that keep time.** Cut layers to one tempo and a whole number of bars. Run them on one clock and bring each in or out on the next bar or beat, at the place it would have reached. MP3 files can carry silence at both ends, which leaves a gap in a loop, so use WAV, FLAC or Ogg Vorbis, or loop a part inside the file, and listen to the seam in the target engine.
- **Distance and side.** In a side or top-down view, measure how far a sound is from the player's character, or from the point the camera looks at when there is none, and take left and right from the camera. Measured from a distant camera, everything sounds equally far away.
- **Captions.** Subtitle speech word for word and name the speaker when it is unclear. For other sounds, say what is happening, such as “The gate is about to close”, rather than naming the sound. Reveal no more than a listener could tell. Show at most two of these at once, the most important first, long enough to read, with an arrow when the source is off screen.
- **Lifecycle.** In a browser, create the audio context on the first gesture and resume it on later ones. Build heavy generated buffers in idle time before that. Muffle the world buses when no rules step has run for a moment, and lower the volume of a hidden tab.
- **Meter without ears.** Expose peak, RMS and voices played, stolen and refused. A good measurement never replaces a listener choosing between a few takes.

When asked to implement, make the smallest change that works and add these deterministic cases as automated tests if the project has a test runner: every rules event has a sound or a stated reason for silence, every spoken line has a file and a subtitle, every file belongs to a line, every essential cue has a caption, and the volume curve maps the default setting to the intended level. Then run the checks in the last section and return the change with its evidence.

## Tune by comparison

- Compare music candidates against the same scene at matched perceived loudness. Listen through the loop point and across transitions. Keep the candidate that supports pacing and leaves room for essential signals.
- Balance ambience under the chosen lead. Compare quiet and dense moments on representative speakers. Check peaks and masking separately. Use the project's loudness targets and measurement windows.
- Give related rewards a recognizable timbre. Distinguish variants through rhythm, contour or duration. When many land together, prioritize the information the player needs, retaining a visual record of each result.
- Trim accidental extra attacks with a clean fade. Test two legitimate warnings close together before adding a cooldown. Pair essential cues with visual or tactile alternatives.

## Credits and proof

Record title, creator, source, permission or license, required wording and modifications for each selected asset. Flag unknown rights before distribution. Generate in-game and copyable recording credits from the same data when relevant. Compare the copied text against what actually plays.

Return an event-to-cue list and the listening comparison. Check recognition without looking, then play muted to verify the alternate channel. If playback is unavailable, state which conclusions come only from code or signal analysis.
