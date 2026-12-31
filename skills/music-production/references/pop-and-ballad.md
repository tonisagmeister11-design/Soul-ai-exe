# Pop and ballads: an instrumental lead that sings

Read this when the request is any of these:
- instrumental pop;
- a pop ballad, a power ballad or a piano ballad;
- an emotional pop cue for a video or a game;
- a song-like piece where an instrument carries the tune.

A band cue (a pop-rock or J-pop band) is written as the band's own instrumental, its melody on one instrument or passed between several by section, and the guitars on their band roles ([anime-opening.md](anime-opening.md), The melody; Arrangement, Who plays what). The lead that sings, below, is the ballad's way and the song-like piece's, and the instrumental version of a song's when it is asked for.

Its sub-styles (up-tempo pop, the ballad, disco, synth-pop, hyperpop), each on the seven axes with its sources, are in [style-map-pop.md](style-map-pop.md).

Contents: [Brief](#brief) · [Form](#form) · [Harmony](#harmony) · [Melody for the lead](#melody-for-the-lead) · [Rhythm and drums](#rhythm-and-drums) · [Arrangement](#arrangement) · [The mix](#the-mix) · [Instruments](#instruments) · [Symptoms and causes](#symptoms-and-causes) · [Sources](#sources)

**Numbers here.** A number given with no source beside it is one of two things: a fact of the skill's own banks and tools, measured here or read from their files, or a setting that is this skill's starting value, to be judged by ear and with `analyze`. The sources named give the sound and the practice; a starting value is no norm of the style.

A J-pop or J-rock band cue in TV size is in [anime-opening.md](anime-opening.md). Electronic dance pop production (sidechain, drops) is in [electronic.md](electronic.md), its synth sounds in [electronic-sounds.md](electronic-sounds.md).

This guide covers two things: a lead instrument that phrases like a voice, and a song form that builds to its chorus. Each piece of guidance names its source; the layouts and tables are example plans built from them, not norms.

## Brief

Settle these from the request; what it leaves open is decided after the piece's words are drawn (SKILL.md, steps 1 and 2), and said so:

- **Pop or ballad.** Up-tempo pop or a slow ballad, and whether the ballad becomes a power ballad when the band enters.
- **The lead.** Which instrument sings, and whether it changes between sections, for example piano in the verse and cello in the chorus (Instruments below).
- **Length.** The cue's or the song's length.
- **Ending.** A final chord or a short tag, or a fade.

## Form

- **Get to the hook early.** Léveillé Gauvin (2018) measured 303 US top-10 singles from 1986 to 2015. Their instrumental intros shrank from about 20 seconds in the mid-1980s to about 5 seconds. Start with the hook, or keep the intro short.
- **Verse, pre-chorus, chorus** (Open Music Theory, Verse-Chorus Form):
  - Verses tend to begin on the tonic.
  - The pre-chorus gains energy toward the chorus through four devices: shorter units, chords that change faster, harmony that leaves the tonic, and an ending left open (Summach 2011). [anime-opening.md](anime-opening.md) lists them with the J-pop build.
  - The chorus is more intense than the verse: a fuller or busier texture, a higher melody, or both (Summach 2012). Choruses most often begin on the tonic.
- **Bridge.** In verse-chorus form a bridge appears once, if at all, with the last chorus after it. It replaces the verse or pre-chorus of its cycle (Open Music Theory).
- **Final chorus.** Bigger than the first: keep some layers back for it, such as strings, a countermelody or a sub-bass layer, so the song has somewhere to build (Senior 2024).

An example layout for an instrumental ballad at 72 BPM, where a 4/4 bar lasts 3.33 s: 29 to 34 bars, about 97 to 113 seconds before the last chord rings out. For 90 seconds (27 bars), make the intro and the turn one bar each, the final chorus four and the tag one.

| Section | Bars | Plan |
|---|---|---|
| Intro | 2 | the hook's first phrase, piano alone |
| Verse | 8 | the lead; piano; the bass from bar 5 |
| Pre-chorus | 4 | strings enter; the harmony leaves the tonic; a fill |
| Chorus | 8 | the hook, higher; the drums enter; strings sustain |
| Turn | 2 | a breath: piano and strings; the new key's dominant |
| Final chorus | 4–8 | up a step: the hook doubled in octaves; the full band |
| Tag | 1–2 | the hook's last phrase, ringing |

## Harmony

- **Loops.** Four chords, I, IV, V and vi, probably turn up in pop more than any others. Open Music Theory names the four-chord schemas they form, each with its own sound:
  - **doo-wop:** I–vi–IV–V, common in 1960s pop; ii can replace IV;
  - **singer/songwriter:** I–V–vi–IV or vi–IV–I–V, common from the mid-1990s. Without an authentic cadence it can leave the tonic ambiguous between the major key and its relative minor;
  - **hopscotch:** IV–V–vi–I, common since 2010.

  The royal road, IV–V–iii–vi, is in [anime-opening.md](anime-opening.md).
- **Plagal and Mixolydian colour.** In a corpus of 100 rock songs, IV was the most common chord after I, especially right before the tonic, and ♭VII was the most common root outside the major scale (de Clercq and Temperley 2011). So IV–I and ♭VII–I sound like pop and rock more than every cadence on V–I ([rock-and-metal.md](rock-and-metal.md)).
- **The key change** (Dalla Riva 2022, 2025):
  - **The lift.** Moving the key up a half or a whole step late in the song was the most common key change for decades: 52% of the key changes in US number-one hits from 1958 to 1990.
  - **Then and now.** From 1960 to 1995, 20–35% of each year's number ones changed key. From 2010 to 2020 only one did, and a few have returned since.
  - **So** treat the last-chorus lift as a choice, not a default.

## Melody for the lead

- **Range.** Perricone (2000) asks of a vocal line whether its range is too great, and whether the range within a section changes too quickly. A higher melody is one of the ways a chorus can intensify (Summach 2012, above).
- **Phrases with breaths.**
  - In pop and rock a phrase typically lasts four bars, one line of the lyric (Open Music Theory, Melody and Phrasing).
  - A phrase ends by resting, holding or resolving, where a singer would breathe (Perricone 2000).
  - A lead that takes a voice's place needs the singer's breaths.
- **The hook and the section.** Pop and rock sections usually have two, three or four phrases: aa′, aa′b or srdc (Open Music Theory). In srdc an idea is stated and restated, departs, and concludes ([climax-and-melody.md](climax-and-melody.md)).
- **Syncopation.** Rock and pop melodies anticipate strong beats, for example a note on the "and" of four tied over the bar line (Tan, Lustig and Temperley 2019). Medium syncopation moves listeners most (Witek et al. 2014).
- **Phrasing on samples.** A sampled lead re-attacks every note unless told otherwise. Use `performance.legato`:
  - crossfade on bowed and wind leads that have recorded dynamics;
  - slur on the others.

  Also use a dynamics curve or CC1 for the cello's vibrato, and bends on guitar ([performance-and-mix.md](performance-and-mix.md)).

## Rhythm and drums

- **The beat** (Open Music Theory, Drumbeats):
  - Most pop drumbeats keep a backbeat: the snare accents beats 2 and 4.
  - Common beats besides the basic rock beat are double-time, half-time and four-on-the-floor.
- **The arrival.** Reserving the drums for a later section gives the song room to build (Senior 2024). A drum pattern usually changes from section to section, and a small fill at the end of an eight-bar section leads into the next (Dow 2010).
- **Tight drums and ghost notes.** Small timing deviations did not make a simple pattern groove more (Frühauf, Kopiez and Platz 2013). Keep the kit tight. Ghost notes are quiet hits between the main ones, and velocities rise toward the end of a bar or a verse (Dow 2010).

## Arrangement

An example plan, built from the points above: build by addition from verse to chorus (McAdams, Goodchild and Soden 2022 describe such gradual addition), and hold layers back so the last chorus has somewhere to go (Senior 2024).

| Part | Verse | Pre-chorus | Chorus | Final chorus |
|---|---|---|---|---|
| Piano | the lead, or chords in the middle register | broken chords rising | chords on the beat, octaves in the bass | the hook in octaves, or high chords |
| Bass | none, or roots from the second half | roots with passing notes | roots on the beat, octaves | the same, louder |
| Drums | none, or a rimshot and hats | a fill into the chorus | full kit, crash on the downbeat | the same; a cymbal swell into it |
| Strings | none | sustained, entering low | sustained chords; a countermelody | the hook an octave up, or a high countermelody |
| Lead | its first register | climbing | higher, the hook | the hook, doubled |

## The mix

- **The lead on top.** Read `lead_presence` in `analyze` ([measuring.md](measuring.md)). In popular recordings the lead voice has stood about 1 dB over the accompaniment since about 1975, higher in pop and country, level with it in rock (Gerdes and Siedenburg 2023: voices, and another way of measuring): a place to look from, not a target.
- **Brightness.** It comes from the percussion and the upper octaves (Elowsson and Friberg 2017). A ballad without drums is darker in `analyze`, and that is expected. Measured here, the recording and the touch change a piano's brightness more than EQ does ([performance-and-mix.md](performance-and-mix.md), A bright pop piano).
- **Width and centre.** The lead, the bass, the kick and the snare are conventionally centred, and other parts spread for width (Flint 2005).
- **Loudness.** Spotify plays tracks at −14 LUFS by default ([Spotify for Artists](https://support.spotify.com/us/artists/article/loudness-normalization/), Loudness normalization); deliver at `target_lufs` −14 with the bus chain.

## Instruments

| Role | Bank and preset |
|---|---|
| Piano | `piano_salamander` 0:0, the Salamander grand, for every piano part, the one that opens a ballad alone too (change the pedal with the harmony, CC64); another piano only for a sound the piece is built on ([piano-and-chamber.md](piano-and-chamber.md)) |
| Electric piano, keys | a Surge electric piano (`studio.py sounds --role keys --name ep`, or `rhodes`, `wurli`, `suitcase`, `e-piano`, `electric`); synth `fm_epiano`, `lofi_keys` |
| Bass | `bass_darkblack` 0:33 (fingers, ghost notes at low velocities), `bass_pick` (brighter); a Surge sub bass (`sounds --role bass --name sub`) or synth `sub_bass` for modern pop |
| Drums | `rusty` (acoustic kit); `drum_synth` 808 or 909 for electronic pop |
| Guitars | `fsbs_clean` (arpeggios and chords), `guitar_shiny` (archtop), `fsbs_dist1`/`fsbs_dist2` for a power ballad; or the direct guitar through its amplifier, played by string (`fsbs_direct` with `mix.amp`: [rock-and-metal.md](rock-and-metal.md)) |
| Strings | `vsco_strings` sections ([orchestration.md](orchestration.md)) |
| Lead | `cello_bigcat` 0:42 (a tenor voice, C2–C6); `iowa_strings` violin or cello; `vsco` solo violin 0:40; `sax_bear` (baritone sax); `vsco` flute 0:73; a Surge lead, warm or bright as the part needs (`sounds --role lead --character warm`, or `bright`); synth `supersaw_lead` or a square with `glide_ms` |
| Pads | a Surge pad (`sounds --role pad`; string machines with `--name string`); synth `warm_pad`, `pwm_strings` with `effects` `chorus` |

Probe a preset before building a part on it ([soundbank-measurements.md](soundbank-measurements.md) has what each bank measured); choose synth patches by the part's job ([sound-selection.md](sound-selection.md)): give each `sounds` query the piece's `--seed` and audition two to four on the part.

## Vocabulary

`studio.py vocabulary --style <the project's style> --seed <the piece's seed>` lists progressions, cadences, textures and devices that this family's sources document (the four-chord loops and the puff schema, the plagal sigh, the prechorus build, the emergent tonic and more), each with what it does, when it fits, ways to turn it and the source and sections it rests on, in an order the seed draws and spread over what they do (lift, darken, suspend, arrive, drive, release, colour, contrast). Record a device the piece uses as `vocab:<id>` in a decision. A baseline, not a limit.

## Symptoms and causes

| Symptom | Likely causes | What to check or change |
|---|---|---|
| The chorus does not lift | the verse as dense and as high as the chorus; no build | a chorus denser or higher than the verse (Summach 2012); the pre-chorus devices; layers held back (Senior 2024) |
| The lead sounds like a keyboard demo | re-attacked notes; constant velocity; no breaths | legato, a dynamics curve, phrase-end rests (Perricone 2000), vibrato or bends |
| Boring after the first chorus | the second half repeats the first | a bridge, which replaces a verse or pre-chorus (Open Music Theory); a final chorus with new layers or a key change |
| Muddy | piano left hand, bass and cellos close together in a low octave | wide spacing low (Open Music Theory, Jazz Voicings); one owner of the low end; a pad's energy below about 200 Hz removed (Senior 2010) |
| The lead is buried | pads and strings in the lead's register | chords kept below the lead (Israels, in [anime-opening.md](anime-opening.md)); mute parts one at a time to find what masks it (Senior 2018); `lead_presence` |

## Sources

The works cited here by author and year are listed in full in [sources.md](sources.md#pop-and-balladmd).
