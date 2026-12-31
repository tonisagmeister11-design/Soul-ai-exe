# Project schema: a tempo that slows, meters that change, game loops

One page of the project schema; [schema.md](schema.md) holds what every project has and names the other pages. Here: `clock.rubato`, `clock.meters` and the project's `loop`.

Contents: [`clock.rubato`](#clockrubato) · [`clock.meters`](#clockmeters) · [`loop`](#loop) · [`loop.layers`](#looplayers)

## `clock.rubato`

`clock.tempo` is the written tempo map ([schema.md](schema.md#the-project)). Optional `clock.rubato` shapes it as played: `{"final_ratio": 0.6, "final_beats": 4, "phrase_ratio": 0.94, "phrase_beats": 1, "q": 2}`.

- The last `final_beats` slow to `final_ratio` of the written tempo along Friberg and Sundberg's (1999) final-ritardando curve (q = 2 a steady braking force, 3 softer), and the last `phrase_beats` before each section boundary ease to `phrase_ratio` and come back at its downbeat. Both are laid out in steps of an eighth of a beat, each at the curve's tempo at its middle but never past the span's end, so the slowest step is a little faster than `final_ratio`, or at it where the last step is a sixteenth of a beat or shorter.
- A tempo point written inside either changes the tempo that is slowed, and the slowing goes on.
- Optional `spans`, `[[from_beat, to_beat, ratio], ...]`, lay further slowings along the same curve, each easing to `ratio` at `to_beat` and back at it; `excerpt.py` writes them so that a passage keeps the piece's ritardandi, which may begin before its first beat or end after its last.
- Spans are not added together. Each lays its slowing in steps of an eighth of a beat, and where two overlap the step begun last holds: `[[12, 16, 0.8], [14, 16, 0.9]]` at 100 BPM stands at 90.9 just before beat 14 and at 99.7 on it, and with the second span begun at 14.0625 the tempo would jump between the two every sixteenth of a beat. Write spans that do not overlap.
- MIDI export, audio and every measurement share the played map; the project keeps the written one.

## `clock.meters`

Optional `clock.meters` changes the meter by bar: `[[1, [4, 4]], [9, [7, 8]], [10, [4, 4]]]`, starting at bar 1 with `clock.meter`, the bars in order, each meter as `clock.meter` takes it.

- Each bar is as long as its meter, and a section starts on a bar line; notes, controllers, tempo points and rubato spans stay in quarter-note beats from the start, so a 7/8 bar is 3.5 beats long.
- A composition script writes it as `Song(..., meters=[[9, (7, 8)], [10, (4, 4)]])`, and `part.note(bar, beat, ...)` and `song.harmony(bar, beat, ...)` place by that bar's length.
- The MIDI files a render delivers (score.mid, composition.mid and each part's) and `export-midi` carry each change as a time signature; review, analysis, excerpts and loops count written bars, and review reads a position's metric weight in its own bar's meter and compares a bar's rhythm only with bars of the same meter (our choice).
- A project with `meters` cannot use `swing`, whose pairs are counted from bar lines of one length.

## `loop`

The optional project `loop`, for music that repeats in a game: `{"start_bar": 0}` loops from the start of that bar (zero-based, like sections) to the end of the last bar. Bars before it play once as an intro. The render then also writes:
- `loop.wav`: 24-bit, with the loop points in a `smpl` chunk;
- `loop.ogg`: Vorbis, with `LOOPSTART` and `LOOPLENGTH` comments in samples (a full render only, and only where FFmpeg has the `libvorbis` encoder: [game-music.md](game-music.md));
- `loop.json`: the loop points in samples, seconds and bars.

In all three, everything that sounds after the last bar (note releases and reverb, up to `tail_seconds`) is folded back from the loop start.

- The WAV carries a cue point at every section start, labelled with the section id; `loop.json` lists them too, and with a constant tempo gives `bpm`, `beat_count` and, where every bar holds the same whole number of beats, `bar_beats` (null in 7/8, 3.5 beats, and with `clock.meters`).
- `report.json` gains a `loop` entry with its checks and a description of the seam, and `review` asks about the seam.
- A loop from bar 1 gets no fade-in at the start of the file, because those frames replay on every repeat.
- See [game-music.md](game-music.md).

## `loop.layers`

Optional `loop.layers`, bus chain only, splits the loop into 2–8 layers for vertical layering: `{"start_bar": 0, "layers": {"base": ["strings", "harp", "bass"], "drive": ["drums", "timpani"], "lead": ["horn"]}}`.

- Every track belongs to exactly one layer, and the parts of one bus to one layer, but for the bus `fx` and under `mix.dynamics` `"wide"` ([game-music.md](game-music.md) says why).
- A full render also writes each layer as `layers/<id>.wav` (and `.ogg` where it writes `loop.ogg`), mixed alone through the same buses and spaces with the master's gain and EQ but not its dynamics, and folded like the loop; together the layers add up to the mix before the master's compressor and limiters.
