# The helpers a composition script calls: `musiclib.blocks`

The helpers of `musiclib.blocks` and the values their arguments take by name: each call with every argument and its default, and what its docstring says. The builder and the other helpers are on [compose-helpers.md](compose-helpers.md); how to use the blocks is in [building-blocks.md](building-blocks.md).

These pages are written from the docstrings in `scripts/musiclib/` (the repository's `tests/helpers_reference.py`), so they say what the code says.

- `musiclib.blocks`: [`seed`](#blocksseed), [`drums`](#blocksdrums), [`bass`](#blocksbass), [`accompaniment`](#blocksaccompaniment), [`pattern`](#blockspattern), [`candidates`](#blockscandidates), [`add`](#blocksadd), [`slides`](#blocksslides), [`articulate`](#blocksarticulate), [`euclid`](#blockseuclid), [`syncopation`](#blockssyncopation)

## `musiclib.blocks`

A drum groove, a bass line or an accompaniment as notes to start from, from the piece's own settings and seed ([building-blocks.md](building-blocks.md)).

### `blocks.seed`

```python
blocks.seed(title)
```

A seed from the piece's title: running the script again gives the same notes, another piece other notes.

### `blocks.drums`

```python
blocks.drums(bars, meter, *, seed=None, feel=None, backbeat=None, kick=None, pulse=None, cymbal=None, complexity=None, intensity=None, fills=None, sections=None, backbeat_sound='snare', rolls=0.0, phrase_bars=4, variation=None, programmed=False, pattern=None, meters=None, config=None)
```

Notes for a drum part: {'notes': [{'on', 'duration', 'pitch', 'velocity'}], 'record': what was chosen}.

`feel` is one of FEELS, the drummers' styles in the Groove MIDI Dataset (straight feels for meters in quarter-note
beats, the *_shuffle feels for 6/8, 9/8 and 12/8).  `backbeat` is one of BACKBEATS, `kick` of KICKS, `pulse` of
PULSES ('feel': the cymbal where the feel's drummers played it) and `cymbal` of CYMBALS.  From 0 to 1:
- `complexity`: how many kicks, off-backbeat snares and open hats a bar holds, as the quantile of what the drummers
  played in a bar of this feel (0.5, their median bar);
- `intensity`: velocities from the drummers' 10th to their 90th percentile, drum by drum and step by step;
- `fills`: 0 none; otherwise a fill ends each section, and within a section one every so many bars, the quantile
  of the drummers' spacing (fills 0.5, their median spacing; 1, their closest);
- `variation` (complexity if not given): how often a bar of the phrase departs from the groove and by how many
  kicks, the quantile of the drummers' (0, the most repetitive; 1, the most varied).
Each may be one value or one per section id, as Drummer's settings belong to a region.  `seed` comes from
`seed(title)`.  None of these but `variation` has a default: a call without one (None) stops and names it.  `rolls`
(0 to 1) adds trap's hi-hat rate changes on sixteenth pulses (beats.md); `phrase_bars` is the cycle the bars vary
over; `programmed` gives each drum one velocity, as a step sequencer does, before a pattern's accents.

`pattern` writes the groove on a step sequencer's grid instead of the layers: {voice: one bar}, a voice of
PATTERN_VOICES and a bar of `steps` characters (sixteenths; twelve in 6/8), x a hit, o a probable hit taken with
complexity's probability (drawn per bar of the phrase), . a rest.  backbeat, kick, pulse and cymbal are then left
out, and seed, feel, complexity, intensity and fills given as ever; fills, intensity, the drummers' velocities and
`programmed` apply as before, and so does `variation`, which adds kicks of its own in some bars of the phrase:
phrase_bars=1, with fills=0, plays the pattern alone, its probable hits the same in every bar of one complexity
(variation=0, the drummers' most repetitive, still adds some in dance, afrocuban, latin_shuffle and neworleans).

`pattern` may also name a plugin's pattern (`<plugin>:<id>`, with `config=`): its voices, each one of PATTERN_VOICES,
played as an inline pattern is, in bars of its own meter only, each hit its accent marks raised by ACCENT.

`meters`, a project's `clock.meters`, makes the block run by run over bars of several meters (_by_runs).

### `blocks.bass`

```python
blocks.bass(chords, meter, *, seed=None, figure=None, complexity=None, intensity=None, low=None, high=None, push=None, fills=None, kick=None, pattern=None, octaves=None, phrasing=None, phrase_bars=4, meters=None, pattern_voice=None, config=None)
```

Notes for a bass line under `chords` (one symbol per bar, or per bar a list of (beat, symbol), the beats counted
from 0 at the bar's first, one less than song.changes() gives, and each under the bar's length).

`figure` is one of BASS_FIGURES:
- 'root': the chord's bass note (its root, or the note after a slash) where the chord begins and at each bar line
  it lasts over; 'root_fifth' (the two-feel) adds the chord's fifth half a bar after each of those, where the
  chord lasts past it (the bass note again under a chord without a perfect fifth);
- 'eighths' and 'octaves': the root in driving eighths, or root and octave;
- 'kick': the kick's rhythm from a `drums` result passed as `kick`, a rhythmic cell shared with it;
- 'funk': the root on the One, then sixteenths off the beat, each with complexity's probability, an octave, the
  root or a ghost note, the last half beat before the next One left open;
- 'bossa': the root on 1, the fifth on the "and" of 2 and on 3, the root on the "and" of 4;
- 'walking': quarter notes, the root on beat 1, chord and scale tones by step on 2 and 3, and before a change a
  half step above or below the next root or its fifth (jazz-and-funk.md);
- 'pattern': the rhythm of `pattern`, a bar of sixteenths: x a hit, o a probable hit (complexity is its
  probability, drawn again in each bar of the phrase), . a rest; the chord's root on each hit.  `pattern` may also
  name a plugin's (`<plugin>:<id>`, with `config=`), and `pattern_voice` its voice where it has several.
`seed`, `figure`, `complexity`, `intensity`, `low`, `high`, `push` and `fills` have no default: a call without one
(None) stops and names it.
`push` ('none', 'phrase', 'changes'): the note of a change struck an eighth early and held over it, at every change
or at the first of each phrase.  `fills` (0 to 1): the probability that a phrase end's last beat (two beats above
complexity 0.5) runs to a half step from the next root in eighths (sixteenths above 0.5).  Complexity is also the
probability that any other change is approached by a whole step from a tone of the chord (arrangement.md).
`octaves` (0 to 1) the probability
that a later note of a chord leaps an octave; `phrasing` the longest a note lasts, in beats (otherwise each note
lasts until the next; those of 'funk' are short).  Velocities: intensity's place between pp and ff on MuseScore's
table.  `meters`, a project's `clock.meters`, makes the line run by run over bars of several meters (_by_runs).

### `blocks.accompaniment`

```python
blocks.accompaniment(chords, meter, *, seed=None, figure=None, complexity=None, intensity=None, low=None, high=None, voices=None, push=None, melody=None, bass=None, answer=None, keep_root=False, pattern=None, phrasing=None, phrase_bars=4, meters=None, pattern_voice=None, config=None)
```

Notes for a keyboard, guitar or pad part under `chords` (as for `bass`), its pitches from `voice_lead`.

`figure` is one of ACCOMPANIMENTS (development-and-groove.md, after Owsinski and Israels):
- 'held': each voicing held; a chord that can take it has its third delayed by the fourth for a beat, a 4-3
  suspension resolving, with complexity's probability;
- 'broken': the chord broken into eighths (sixteenths above complexity 0.5), up, down or up and down, the seed
  choosing per chord;
- 'alternating': the lowest tone on the beat, the rest of the chord on the "and" with complexity's probability, as a
  Session Player pattern's probable hit, a sixteenth or an eighth long (uniformly: the touch varied);
- 'syncopated': comping, short chords (a sixteenth or an eighth, uniformly) on the eighths, the change struck and
  each other free eighth taken with complexity's probability;
- 'strum': the chord down on the beats and up on the "and"s, each upstroke taken with complexity's probability, for
  a guitar with `strum` in musiclib.expression;
- 'offbeat': the skank, a short damped chord on each off-beat (Wikipedia, Reggae; Ska), and with complexity's
  probability the double skank, a second stroke a sixteenth later, which reggae's slower tempos allowed (Wikipedia,
  Reggae); reggae's chord on 2 and 4 alone is a 'pattern';
- 'pompe': gypsy jazz's la pompe, four staccato downstrokes a bar with a slight emphasis on 2 and 4, a quick
  upstroke before 1 and 3 (Persinger 2014; the emphasis also Wikipedia, Gypsy jazz); the softer 1 and 3 and the
  upstroke's length are this skill's;
- 'batida': the bossa nova guitar's beat, in 4/4 the chord on beats 1 and 2 and the "and" of 3 (in 2/4 both eighths
  of beat 1 and the second sixteenth of beat 2: Wikipedia, Bossa nova), an eighth long; a pushed chord rings over
  the bar line; the thumb's bass is the bass block's ('bossa') or keep_root's;
- 'pattern': the rhythm of `pattern` (as for `bass`, a plugin's too), the whole voicing on each hit.
`seed`, `figure`, `complexity`, `intensity`, `low`, `high`, `voices` and `push` have no default: a call without one
(None) stops and names it.
`push` as for `bass`.  `melody` and `bass` give those parts' notes ({'on', 'duration', 'pitch'}): the voicing stays
a minor third under the melody's lowest pitch in each chord and clear of its pitches (`voice_lead` ceilings and
against), and with `answer` (on whenever either is given, unless answer=False) the optional hits of 'alternating' and
'syncopated' and the o of a 'pattern' leave the eighths where the melody or the bass strikes, commentary on the melody
rather than its rhythm, chords in answer to the bass's rhythm (Israels); a strum's upstrokes and the double skank do
not look.  `phrasing` the longest a chord lasts, in beats.  Velocities as for `bass`.  `meters`, a project's
`clock.meters`, makes the part run by run over bars of several meters (_by_runs).

### `blocks.pattern`

```python
blocks.pattern(ref, voice=None, config=None)
```

A plugin's rhythm pattern (`<plugin>:<id>`, from the configuration where the plugin is enabled, or the
registry a command holds): its voices, {voice: one bar of x, o and .}; with `voice`, that voice's bar.  `bass`,
`accompaniment` and `drums` take the same name as `pattern=` (with `config=`) and play it with its accents.

### `blocks.candidates`

```python
blocks.candidates(n=4, pool=24, block='drums', **settings)
```

`n` parts for the same settings, spread over onset density and syncopation: made from `pool` seeds derived from
the piece's seed, then picked one by one as far as possible from those already picked (the spread of
quality-diversity search without its measure of quality, Mouret and Clune 2015).  `block` is 'drums', 'bass' or
'accompaniment', with that block's settings.  Choose one for the brief; its 'seed' gives it again.

### `blocks.add`

```python
blocks.add(track, result, prefix, gate=None)
```

Put a block's notes into a project track: ids `prefix`0, 1, ..., each note's velocity (and `gate`, if given)
under performance.notes.  An id already taken is refused before any note is put in.

### `blocks.slides`

```python
blocks.slides(notes, share, seed, overlap=0.125)
```

A bass line's slides: with `share`'s probability, a note followed by one of another pitch, after a rest of a beat
at most, is held `overlap` beats into it, so that on a patch that glides between overlapping notes (Surge with
`surge.glide_ms`, or a `mono` built-in patch) the second slides from the first.  UK drill slides its 808 (Wikipedia, UK drill), acid house programs a
slide per step (Wikipedia, Acid house); which notes slide is the seed's choice.  Notes struck together are left as
they are.  Returns new notes.

### `blocks.articulate`

```python
blocks.articulate(notes, ratio)
```

Each note's length set to `ratio` times the time to the next onset (notes struck together share it).  Eerola,
Friberg and Bresin (2013) varied articulation at 1 (legato), 0.75, 0.5 and 0.25 (staccatissimo): shorter notes
moved listeners' ratings toward happy, legato toward sad and peaceful.  The last onset's notes take `ratio` of their
own length.  `ratio` from 0.05 to 1; returns new notes.

### `blocks.euclid`

```python
blocks.euclid(k, n, rotation=0)
```

k onsets spread as evenly as possible over n steps (Toussaint 2005), rotated by `rotation` steps.

### `blocks.syncopation`

```python
blocks.syncopation(onsets, weights)
```

Longuet-Higgins and Lee's (1984) syncopation of a cyclic pattern of onsets (steps): for each onset, the strongest
position before the next onset that is stronger than its own, minus its own weight; per onset.

### Values `musiclib.blocks` takes by name

| Name | For | Values |
|---|---|---|
| `blocks.FEELS` | `drums`' `feel` | `afrocuban`, `dance`, `funk`, `hiphop`, `jazz`, `jazz_shuffle`, `latin`, `latin_shuffle`, `neworleans`, `rock`, `rock_shuffle`, `soul` |
| `blocks.BACKBEATS` | `drums`' `backbeat` | `normal`, `half`, `double`, `dembow`, `blast`, `eighths`, `none` |
| `blocks.KICKS` | `drums`' `kick` | `one_three`, `four_floor`, `syncopated`, `tresillo`, `euclidean`, `eighths`, `double`, `none` |
| `blocks.PULSES` | `drums`' `pulse` | `quarter`, `eighth`, `sixteenth`, `offbeat`, `feel`, `none` |
| `blocks.CYMBALS` | `drums`' `cymbal` | `closed_hat`, `open_hat`, `ride`, `shaker` |
| `blocks.PATTERN_VOICES` | the voices of `drums`' `pattern` | `kick`, `snare`, `clap`, `rim`, `closed_hat`, `pedal_hat`, `open_hat`, `ride`, `crash`, `tom_high`, `tom_mid`, `tom_low` |
| `blocks.BASS_FIGURES` | `bass`' `figure` | `root`, `root_fifth`, `eighths`, `octaves`, `kick`, `funk`, `bossa`, `walking`, `pattern` |
| `blocks.ACCOMPANIMENTS` | `accompaniment`'s `figure` | `held`, `broken`, `alternating`, `syncopated`, `strum`, `offbeat`, `pompe`, `batida`, `pattern` |
| `blocks.PUSHES` | `bass`' and `accompaniment`'s `push` | `none`, `phrase`, `changes` |
| `blocks.DYNAMICS` | the velocity of each dynamic marking | `ppp` 16, `pp` 32, `p` 48, `mp` 64, `mf` 80, `f` 96, `ff` 112, `fff` 126 |
