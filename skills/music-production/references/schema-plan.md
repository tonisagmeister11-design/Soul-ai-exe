# Project schema: the piece's words, plan, style, harmony and decisions

One page of the project schema; [schema.md](schema.md) holds what every project has and names the other pages. Here: what the project records of the piece beside its notes. None of it is a note; `validate` checks its frame, `review` reads the score against it, and in a version-2 project the performance by default reads the plan, the style and the harmony ([performance-and-mix.md](performance-and-mix.md#the-performance-by-default-performanceversion-2)).

| Field | Written in | What reads it |
|---|---|---|
| [`association`](#association) | step 2 | `review` asks once where the field, its whole or three levels of what it gave are missing; a draw's `seed` sets how far the performance by default goes |
| [`plan`](#plan) | step 3, before the notes | `review`, `round`, `analyze` and the performance by default |
| [`harmony`](#harmony) | step 3, with the chords | `review` reads the pitched parts against it; a piano part's pedal by default lifts at its changes |
| [`style`](#style) | steps 1 and 2 | `validate`, `review` for its limits, and the performance by default (a grid style) |
| [`decisions`](#decisions-authorship-and-revision_history) | step 7, answering a review question | `review` does not ask an answered question again |
| [`plugins`](#plugins) | when a reference names a plugin | `validate` and every command with a configuration |

## `association`

Optional `association` keeps what the piece started from beside the request (SKILL.md, step 2):

```json
"association": {
  "source": "draw", "seed": 548970676,
  "words": ["scarlet", "stapler", "sewer", "sauna", "screwdriver", "motel", "mesa", "whittle", "leek", "crimp", "lemur", "tram"],
  "whole": "A night tram crosses the mesa to a motel whose scarlet sign has gone out ...",
  "gives": [
    {"level": "form", "what": "seven scenes in the order of the journey", "where": "all sections"},
    {"level": "rhythm", "what": "the tram's wheels, 3+3+2", "where": "tram, bars 9-28"},
    {"level": "harmony", "what": "the scarlet chord, B-flat over D", "where": "bars 5-6, 29-44, 95"}
  ]
}
```

- `source`, `seed` and `words` are copied from the `association.json` that `studio.py words` wrote in the project folder (`source` is `draw`, or `user` for words the user gave, which have no `seed`); the file's `count`, `list_words` and `list_sha256` (how many words were drawn, how many the list holds, and its hash, with which the draw can be made again) may be copied with them, and a record of none may keep the file's `reason`.
- `whole` is the one scene, story or chain that holds the request and every word.
- `gives` says what the whole decided, level by level, and where it is heard.
- A piece whose user asked for no association records `"association": {"none": "<why>"}`.
- `validate` checks the frame only. `review` asks once for a project without the field, for words without their whole, and for a whole that gave the music fewer than three levels (`association.missing`, `association.whole`, `association.gives`); nothing refuses a project for it, and nothing checks that the whole is a good one: that is for its reader.

## `plan`

Optional `plan` is the piece's plan as data, written before the notes and kept:

```json
"plan": {
  "identity": "what makes this piece itself, in your words",
  "high_point": {"section": "top", "means": "by what it is the high point"},
  "sections": [
    {"section": "verse", "sounds": ["drums", "bass", "keys", "lead"], "leads": "lead"},
    {"section": "chorus", "sounds": ["drums", "bass", "keys", "lead", "brass"], "leads": "lead", "answers": ["brass"],
     "register": {"lead": "higher"}, "harmony": "faster", "dynamics": "louder",
     "differs": "what sets it apart from the section before, in your words"}
  ]
}
```

Every field is optional and a section may be left out: the plan holds what you commit to and nothing else, and it has no form to fill.

### What a section of the plan commits to

- `sounds` is all the parts that sound in the section, attacked there or held into it: a list of some of them reads as a difference, so leave it out if you commit to only a few. Parts the plan names and the project does not have yet are asked about once, in one question for the whole plan (`plan.unwritten:<the parts>`), so a score reviewed before its other parts are written shows its real differences; a decision on it covers those parts and no other. A part `start` made holds its placeholder note, so it counts as written.
- `leads` and each part of `answers` attack in it.
- Where the lead passes from one part to another inside a section, `leads` is a list of spans instead, each `{"part": id, "from": [bar, beat], "to": [bar, beat]}` (bars counted in the piece from 1, beats in quarter notes from 1 as the builder writes them, `to` not included, so `[57, 1]` ends a span at the end of bar 56), written in order and not overlapping, for example `"leads": [{"part": "flute", "from": [41, 1], "to": [49, 1]}, {"part": "fiddle", "from": [49, 1], "to": [57, 1]}]`: each span is a commitment of its own (`leads flute orchard.1`), kept where its part sounds in it, attacked there or held into it; a span outside its section or at a beat its bar does not have is a difference that says so.
- `analyze` then reads each span's carrier against everything else sounding in it (`lead_spans`, [outputs.md](outputs.md)), and the defaults of version 2 take the part a span names as the lead there.
- `register` gives a part `higher`, `lower` or `same` against the last section it played in (its median pitch there and here; 2 semitones count).
- `harmony` is `faster`, `slower` or `same` against the section before (chord changes a bar, as the review's glance counts them).
- `dynamics` is `louder`, `softer` or `same` against the section before (the mean written velocity of every note begun in the section, all its parts together; 3 counts; levels and automation of the mix are not read);
- `dynamics` may also be `builds` or `fades` (values of `dynamics`, not fields of their own), read within the section alone, a first one too: the mean written velocity of the notes begun in its last quarter (in beats) against its first quarter's, 3 counting either way, and a quarter without notes leaves it unread.
- No velocity and no register is read from a recording: where a part that plays audio files sounds in what `dynamics` compares, and for its own `register`, the commitment is neither kept nor asked about (`unread` in score_review.json says why); nor is one that hangs on whether a recording whose file does not tell its length still sounds there.
- A plan section's `feel` (version 2), `"grid"` or `"free"`, keeps the section on the grid or plays it a little more freely (performance-and-mix.md, The performance by default).
- Its `intensity`, a number from 0 to 1, is how intense you plan the section to be: a round sets the planned arc beside the level its render measures in each section (`arc` in round.json), as a description, never a question.
- `identity` and `differs` are your words and are compared with nothing; the high point's `means` are shown and judged by nothing, since a high point need not be more parts or more notes.

### What reads the plan

- `validate` checks the plan's frame only: it may name a part or a section the score does not have yet.
- `review` reads the score against each commitment and asks where they differ (`plan:<section>`), with the figures, and describes the top line of the part that `leads` in each section (`lead_top_line`: its median pitch, the highest of the notes begun together; a description, compared with nothing), or of each span's part within its span (`lead_spans`); the score or the plan may be the one to change.
- `round` keeps the plan as first written (`plan_first` in round.json) and says where a later plan no longer says the same, so a plan rewritten to fit the score is seen as that.
- A project without a plan is asked for one (`plan.missing`); a decision can answer that for a piece that needs none.
- A passage cut from the piece with `excerpt.py` keeps this plan whole and adds `passage` (`first_bar` and `bars`, in the piece's bars): the plan is read against the piece, and the review of a passage asks nothing of it.

## `harmony`

`harmony` may be a list of `{"bar": 1-based, "beat": 0-based quarter offset (optional), "symbol": "F#m7/A", "transpose_semitones": 0}` (the builder's `song.harmony(bar, beat, symbol)` writes it with beats counted from 1, as notes are).

- It adds no note to the render; `review` uses it to name the notes outside the written chord as embellishing tones and to question those not resolved by step; a chord restated with the same notes continues.
- In a version-2 project the pedal a piano part takes by default lifts at each change of its chord symbols ([performance-and-mix.md](performance-and-mix.md#the-performance-by-default-performanceversion-2)).
- Unknown symbols are listed, not guessed.
- Older free-form harmony objects remain accepted and are not checked.
- The renderer never infers or enforces harmony; `review` only questions notes against it. You must author the notes.

## `style`

Optional `style` places the piece on the style maps ([style-maps.md](style-maps.md)): an entry, `"style": "family/sub-style"`, or a primary entry with entries borrowed for some axes, `"style": {"primary": "family/sub-style", "borrow": {"rhythm": "family/other"}}`.

- The axes are `tempo`, `harmony`, `melody`, `rhythm`, `timbre`, `form` and `mix`; each is governed by the entry borrowed for it, otherwise by the primary one.
- `validate` refuses an entry the maps do not have.
- `review` takes each check's limits from the entry governing the check's axis, and its record `limits` gives every limit with its origin: a source, or `ours` where the project set the number itself ([style-maps.json](style-maps.json)).
- The renderer takes no sound from `style` (a composition script's `vary` chooses a part's preset by it when the script runs); in a version-2 project the performance by default reads it: in a grid style (every electronic style but ambient, every beats style) no tempo line is drawn and a section is played on the grid unless its plan says `"feel": "free"` ([performance-and-mix.md](performance-and-mix.md#the-performance-by-default-performanceversion-2)).
- An entry of a plugin the user installed is `<plugin>:<family>/<sub-style>` ([plugins.md](plugins.md)).

## `decisions`, `authorship` and `revision_history`

Optional `harmony`, `decisions`, `authorship` and `revision_history` retain compositional intent.

- A decision that begins with a review question's identifier and a colon (`"stiffness:keys: a sequenced arpeggio, meant"`; the identifiers are in the review's summary and in `questions` of score_review.json) answers that question: `review` lists it under `answered` with the reason and does not ask it again for as long as the question keeps that identifier.

## `plugins`

Optional `plugins` (0.14) records the version of each plugin the project's references name (a style entry, a synth part's `synth.preset` written `<plugin>:<name>`): `{"<name>": {"version": "0.1.0", "manifest_sha256": "<64 hex>", "source": "<repository URL>", "commit": "<40 hex or null>", "folder": "<its folder in the repository, where it was taken from one>", "kept": {...}}}` (a plugin added from a local folder has `null` for both: its manifest's SHA-256 pins it, and no folder of the machine is written into the project).

- A composition script declares it with `song.pin(...)`; `validate` refuses a plugin reference without one ([plugins.md](plugins.md#projects-record-their-plugins)).
- `kept` (0.18): `{"synth_presets": {"<preset>": {...}}}`, the patch of each of the plugin's presets the project names, as the pinned version gives it, each checked as a synth patch; `Song.save` with a configuration, `start` and `plugin pin` write it.
- A command whose configuration enables another version reads it, with a warning naming both; where the plugin is missing or not usable, a style entry is read for its form (the checks it governs not asked) and a preset part plays its kept patch, with a warning; `validate` prints such a warning, `review` and `render` keep it, and `profile` and `export-midi` go on without one. A preset part with no kept patch stops the command ([plugins.md](plugins.md#projects-record-their-plugins)).
- A pin is data: it installs and enables nothing.
