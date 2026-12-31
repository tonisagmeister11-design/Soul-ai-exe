# Trailer, music and sound

## Structure

- Cut to the bars of the score (60 BPM → 4 s bars). Map the music first (quiet pulse, drops, climax, re-hits, fade)
  and place shots; the most spectacular move on the climax (e.g. a spiral up the hero peaking on the hit, with god rays
  ramping in).
- Example 64 s cut: wide 8 · chase 4 · crane-up 4 · trunk 4 · fast orbit 4 · track through trees 4 · globe 6 ·
  spiral 6 (climax) · flock 4 · arc 8 · crane down 4 · home 8.
- Per-shot settings live in the shot table: `dur, fov, dof, mb, punch, tint, vol, shaft, shth, storm, hand, mist`.
- **Generated music does not keep the tempo you asked for.** Find the real hits with librosa (onset strength + beat
  track) and move the cuts onto them (Last Harbor: 20.15 · 24.23 · 28.27 · 32.26 … ≈ 63 BPM, last note at 48.3 s). Every
  cut changes the shot size — wide → wide from the same side reads as a jump.
- **Check the end card's credits against the facts before rendering** (who made the music and sound, which models). A
  wrong credit is baked into every frame of the film.
- **End card**: picture fades to black over ~2.8 s through the last hit; the title rises out of black over ~1.8 s,
  then a subtitle line, by-line and links, then tech credits; hold 7+ s; fade out before the loop. A hard cut to the card
  feels too fast. Keep ambience under the credits.
- `LOOP = music length + end card`; pad the music buffer with silence to LOOP.

## Music

ElevenLabs Music with a composition plan locked to the cut (sections in ms, min 3000 ms each), or a synthesized score
rendered once via `OfflineAudioContext`. Stream it with progress (for the loader), decode, pad to LOOP.

**The audio clock is the master clock** when sound is on:
`T = (ctx.currentTime − outputLatency − when + offset) % LOOP − lag`. Start the AudioContext synchronously inside the
click; race `ctx.resume()` with a 2.5 s timeout (some phones never settle it).

## Ambience and effects

- Looping beds (wind, air, leaves) whose gains follow the same gust function that bends the grass.
- Cued one-shots `[time, name, level, pan]` with a per-file peak offset so the loudest moment lands on the cue; thunder
  derived from the lightning list + delay. Duck cues under the loudest music drop (×0.4) so the sum stays < 0 dBFS.
- Field recordings (Pixabay etc.) usually beat generated SFX for nature; generated SFX are fine for specific creatures.
  Screen them with an audio-analysis model, then trim/filter/normalise with ffmpeg (ebur128, alimiter).
- Avoid wing flaps that sound like "pages flipping" and short repeated whooshes on every cut; prefer low whooshes as
  pre-laps into cuts and swishes only for real near-passes. Engines must be clearly audible.
- **A sound that "cuts the ears"**: find it by measurement — RMS and the share of spectrum above 3 kHz per layer in the
  window the listener names. In Last Harbor it was an engine-surge effect at −7 dB on the climax; −26 dB (20× quieter)
  dropped the high-frequency share of that window from 0.17 to 0.035 and the music hit came through.
- Do **not** use `DynamicsCompressorNode` (make-up gain, flattened dynamics); use group levels, a soft limit, peak
  normalisation. Offset simultaneous oscillator starts (phase clicks).
