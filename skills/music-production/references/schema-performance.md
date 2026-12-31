# Project schema: how a part is played

One page of the project schema; [schema.md](schema.md) holds what every project has and names the other pages. Here: the fields of a part's `performance` beside its notes' entries (`performance.notes`) and its controllers (`cc`), which are on that page. What they are for and when to use them: [performance-and-mix.md](performance-and-mix.md).

| Field | What it does |
|---|---|
| [`cc_mode`](#performancecc_mode) | how controller points join: held or ramped |
| [`offset_ms`](#performanceoffset_ms) | moves all the part's notes in time |
| [`swing`](#performanceswing) | swings pairs of notes |
| [`bend`, `bend_range`](#performancebend-and-bend_range) | pitch bends |
| [`legato`](#performancelegato) | slurs on a sampled line: a glide on one sample, or the bank's legato presets crossfaded |
| [`bow_change_s`, `bow_ms`](#performancebow_change_s) | bow changes on long notes under crossfade legato |
| [`round_robin`](#performanceround_robin) | repeated notes and drum hits that do not repeat one sample |
| [`dynamics`](#performancedynamics), [`dynamics_mode`](#performancedynamics_mode) | a curve played on the bank's recorded dynamics |
| [`defaults`, `shaped`](#performancedefaults-and-shaped) | the performance by default of a version-2 project, part by part |

## `performance.cc_mode`

`performance.cc_mode`: `step` holds each controller value until the next point (default for SoundFont/noise tracks); `linear` ramps continuous controllers between points at 1/32-beat resolution (default for additive).

- Switch controllers 64–69 always step.
- Write ramps as breakpoints, not dense lists.
- MuseScore "Expr." presets (banks 17/18 of MS Basic) are driven by CC2 and are near-silent until CC2 is written; `review` reports a missing CC2.

## `performance.offset_ms`

`performance.offset_ms`: −300…300, moves every note of the part as performed, in the MIDI and in the audio; only the audio of a part played backwards (`reverse`) and of a legato note that enters by a crossfade (`legato`) leaves it out; controllers, bends and `dynamics` stay on the beats they are written on. For example −90 for sampled section strings whose recorded attack takes a few hundred milliseconds.

- Per-note `timing_ms` still applies on top.

## `performance.swing`

`performance.swing`: `{"ratio": 0.5–0.8, "unit": 0.5}` swings the part: in each pair of `unit` notes (0.5 beat swings eighths, the default; 0.25 sixteenths; 1 quarters) the first takes `ratio` of the pair, so 0.5 is straight, 0.667 a triplet feel and 0.75 dotted.

- Notes on the start of a pair stay put, and anything inside the pair moves in proportion, ends as well as onsets.
- Pairs are counted from each bar line, as a drum machine delays the even-numbered steps of the beat (Linn 2013), so every bar swings alike; a bar holding an odd number of units (eighths in 5/8 or 7/8, quarters in 3/4) plays its last one straight.
- It changes the performance (MIDI and audio), not score exports; `timing_ms` applies on top.
- Drum machines write the same number as a percentage (66% for a triplet feel).
- In recorded jazz the ride cymbal's ratio falls as the tempo rises, from about 3.5:1 (0.78) at slow tempi to nearly even eighths around 300 bpm, and soloists swing less than the drummer (Friberg and Sundström 2002), so the parts of one band need not share a ratio.

## `performance.bend` and `bend_range`

`performance.bend`: `[[beat, semitones], ...]` in time order, ramped linearly (two points on one beat make a jump); `performance.bend_range` (1–24, default 2) is the deflection at full wheel, sent as RPN 0 before the part.

- Bends act on the whole channel, so they suit monophonic parts.
- SoundFont tracks get pitch-wheel events; the additive engine adds the same curve to its pitch.
- Score exports (`expressive=False`) leave bends out.

## `performance.legato`

Two forms: a glide on one sample (the default), and the bank's legato presets crossfaded (`"mode": "crossfade"`).

### One sample with a glide

`performance.legato` (SoundFont tracks): `{"max_interval": 5, "glide_ms": 25, "gap_ms": 40, "max_notes": 4}`, with a `performance.bend_range` of at least `max_interval` plus the largest written bend (the default of 2 is refused here: write `"bend_range": 5`).

- **A slur holds only where the first note reaches the next as played**, within `gap_ms`: a second note played later than the first (`timing_ms`), or a first note its `gate` ends sooner, can leave more than that between them, and the second is then struck anew.
- At render time only, notes that follow within `gap_ms`, change pitch and stay within `max_interval` of the group's first note sound as one sample (up to `max_notes` per attack) and the wheel glides to each later pitch over `glide_ms`; authored `bend` adds on top (the two curves are summed; the glide arrives at a joined note's pitch at its onset, so a bend written from there is measured from that note: a bend from two semitones below into an E4 slurred from C4 starts on D4, and one written earlier, while the glide is still on its way, lies lower by what the glide has left to go).
- `bend_range` must cover `max_interval` plus the largest authored bend.
- The part plays one line: two notes that overlap as written are refused, so a double stop's second note goes to a part of its own.
- Exported MIDI keeps every written note.

### The bank's legato presets, crossfaded

`performance.legato` with `"mode": "crossfade"` (and `crossfade_ms` 20–400, default 100; `gap_ms`, default 40; `max_interval` 1–24, default 12, at most 12 with `portamento_ms`): a single line on a bank with legato presets.

- A note that follows its neighbour within `gap_ms` and `max_interval`, with no other note sounding, starts from the bank's legato preset (bank 32 + k), past the recording's attack, and the two notes cross over with equal-power curves in up to `crossfade_ms` (fast notes leave less); the entering note leaves out `offset_ms`, as far as the note before it has begun.
- Chords and repeated notes attack as written.
- Needs the part's dynamic layers too (below).
- `performance.legato` crossfade options: `portamento_ms` (0–300, default 0) slides a legato note at least three semitones from the one before into its pitch, the wheel starting `portamento_from` (0.2–1, default 0.6) of the way back toward the previous note and easing in over that many milliseconds; a part with its own `bend` keeps those instead.

## `performance.bow_change_s`

`performance.bow_change_s` (2–12, crossfade legato only): a note that sounds longer than twice this is cut into even stretches of this length or up to half as much again, each re-entered from the legato preset over `bow_ms` (20–200, default 60), as a string player changes bow on a long note.

## `performance.round_robin`

`performance.round_robin` (true or false, pitched SoundFont parts): a note that repeats a pitch within 1.2 s plays, by a draw of its own (from its id, key and tick, the same on every render), its own key or a key up to two semitones away whose zone holds another recording, with the wheel bringing it back to pitch, so a bank without round robins does not repeat one sample by rote (musiclib/variation.py; from 0.12 a draw per note, not a count kept per pitch, so a part that uses it sounds a little different from 0.11).

- Not with pitch bends of the part's own.

A drum part:

- A drum part varies the takes its bank records on neighbouring velocities: each hit takes one of its layer's takes by a draw of its own (from the hit's id, the key it plays and where it falls in the piece, together: the same on every render, and another draw when the hit is moved or its key changed), at the nearest velocity inside the layer that holds that take (a step or two away where a layer has up to four takes, at most one fewer than its takes), so a groove written at one velocity per piece does not play one sample throughout.
- A hit has the take of the hit before it on that drum and layer about one time in N, where the layer has N takes (a chance, not a count).
- Until 0.6 a drum stepped through its takes in order, so a drum part of an older project now plays other takes of the same hits.
- Choosing a take changes only the MIDI given to the synthesizer. The project keeps the velocities you wrote; `effective.json`, `composition.mid` and the parts' MIDI have them as the performance by default leaves them (uneven strokes, softer hi-hats off the beat: [performance-and-mix.md](performance-and-mix.md#the-performance-by-default-performanceversion-2)), before a take is chosen.
- To play a drum part at exactly the velocities you wrote, turn both off on the part: `"performance": {"round_robin": false, "defaults": false}`. `round_robin` false alone leaves the defaults at work. With both off, hits of one key at one velocity all play one recording, and no backbeat is delayed.

## `performance.dynamics`

`performance.dynamics`: `[[beat, 0–127], ...]` in time order, linear between points, played on the recorded dynamics of the part's bank (the presets at banks 16 + k on its program; the part's own patch must be bank 0).

- The recordings are spaced evenly from 0 to 127, so a preset of two plays its loud take from 64 up.
- `review --config` names a part whose preset has none, with the programs that do, and a render stops on it before anything is synthesized.
- By default (`dynamics_mode` "take", below) each note plays one of them; with `dynamics_mode` "crossfade" the part is rendered once per recorded dynamic and the renders are crossfaded along the curve, equal-power between neighbours in the middle half of the span between them (one take alone near each recorded dynamic) and corrected for their correlation.
- Either way the level follows the velocity curve of a plain preset (64 sounds about 12 dB under 127).
- Velocity then changes nothing, and a part with crossfade legato but no curve takes one from its notes' velocities.
- The stem receipt reports the layers used under `expressive`.
- Exported MIDI carries the curve as CC1, so the part may not write CC1 itself.

## `performance.dynamics_mode`

`performance.dynamics_mode`: `"take"` (the default) or `"crossfade"` (above).

- In take mode each note plays one recorded dynamic, the one nearest the curve's mean over the note, so two takes of a note never sound together and nothing comb-filters; the curve still moves within the note as level (the layers' own offsets interpolated, so the level depends on the curve alone) and as tone, a blend toward the neighbouring dynamic's spectrum learned from the bank's own layers (1/3-octave envelopes of the same notes at two dynamics, as a linear-phase filter).
- Crossfades suit a section's long swell, where two takes sounding together read as more players; on a solo they comb-filter.
- Neighbouring dynamics of one note agree in phase only by chance: over a steady 0.2 s their correlation is near 0 at zero lag in every bank built here, and no shift within 1.5 ms brings the string layers (VSCO sections, the Iowa solos) much past 0.5, though it would bring VSCO's winds and brass to 0.75–0.94.
- The receipt's `expressive` gives the takes used and the morph's reach.

## `performance.defaults` and `shaped`

- `performance.defaults` (a version-2 project): `false` turns the performance by default off for the part, or an object turns single defaults off, each set to false (`{"strum": false}`; `swells`, `piano`, `strum`, `drums`, `strokes`). Left out, or null, they are on; `true` alone is refused, and a `true` in the object changes nothing: a default the project turns off (`performance.off`), or does not ask for (`performance.on`), stays off.
- `performance.shaped` is written by `musiclib.expression.apply`: what it has already shaped in the part's notes (`"strum"`, `"cymbals"`), so that the defaults do not shape it again.
