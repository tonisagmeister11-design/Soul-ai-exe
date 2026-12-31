# Sound

Contents: the rule, where to get recordings, cut and fit, keywords by subject, mix, check.
Bold words are the terms to search for.

## The rule: real recordings only

- **Never make game sounds from generated noise.** No white noise bursts, sine beeps, synthesised clicks or "wind" out of filtered noise, also not as a quiet stand-in. They sound cheap at once. Use recordings of the real thing.
- No fitting recording found: leave the sound out, say which one is missing, and name what to search or record. Do not fill the gap with a generator.
- Allowed: cutting, fading, layering, pitch, equaliser, reverb and loudness on real recordings. Retro games whose style is chip sound are the one exception, and only when the user wants that style.
- "Real" also means the right thing: read the description. Some "gun reload" files are door handles. A good replacement recording (foley) is fine when it sounds right; say so in the source list.

## Where to get them

Take files that need no licence (CC0, public domain) unless the user says otherwise.

| Place | Note |
|---|---|
| OpenGameArt | filter: sound effect, licence CC0. Direct download |
| Freesound | filter CC0; the original file needs a free account, so ask the user to download it |
| Wikimedia Commons | public domain and CC0; nature, machines, places |
| Kenney | CC0 packs: interface, impacts, footsteps |
| Openverse | `python scripts/fetch_refs.py OUT "forest birds" --audio` searches several at once |

Read the licence on the page of the file itself, not only in the search result. "Royalty free" is not CC0: such packs often forbid sharing the files in a public repository. CC BY needs a credit. Never take sound out of other games or films. Write file, title, author, page and licence into `SOURCES.md`.

## Cut and fit

1. Look at the waveform. Find each event by its loud start (**transient**), cut a few ms before it, fade both ends 3-10 ms against clicks.
2. One file per event, not one long file for a whole action. Fire each on the **animation event**: the magazine click on the frame where the magazine stops.
3. **Round robin**: at least 3-4 takes for anything heard often, never the same twice in a row, plus small random pitch (2-4 %) and level (1-2 dB).
4. Layers for weight: **mechanical** (click, slide), **body** (thump), **cloth** (sleeve), **tail** (room or forest echo). For a reload the few main events matter; do not add every rattle.
   The layers of **one** hit start together: put their loud starts within about 5 ms of each other, by the waveform. From about 20 ms apart they sound like two hits. Only the tail may come later.
5. Loops: cross-fade end into start, longer than 30 s for ambience, no bird or knock that people recognise the second time.

## Keywords by subject

- Weapon: **dry fire**, **magazine release**, **mag drop**, **mag insert**, **seat / slap**, **slide rack**, **slide release**, **safety click**, **casing drop** by surface, **shot tail**, **distant shot**, **supersonic crack**, **suppressed**, **handling foley**, **cloth rustle**, **weapon sway rattle**. First person and third person get different versions.
- Steps: **surface switch** (grass, leaf litter, gravel, mud, wood, stone, water), **heel and toe**, **scuff**, **landing**, **gear rattle**, speed and weight as parameters.
- Forest and water: **wind in conifers**, **leaf rustle**, **dawn chorus**, single calls at random places, **insects**, **branch creak**, **lapping shore**, **distant water**. Birds stop when something loud happens.
- Rooms: **room tone**, **electrical hum**, **drip**, **settling creaks**, **impulse response / convolution reverb**, **early reflections**.
- Interface: short, soft, from materials of the game world; confirm, back and error clearly different.
- Music: **stems**, **vertical layering**, **horizontal re-sequencing**, **stinger**, **ducking**, silence before important moments.
- Technique: **spatialisation / HRTF**, **attenuation curve**, **occlusion and obstruction** (low-pass by a ray to the source), **reverb zones and sends**, **Doppler**, **RTPC / parameter**, **snapshot / mix state**, **sidechain**, **voice limiting and priority**, **HDR audio**, **random container**. Tools: **FMOD**, **Wwise**, **MetaSounds**, **Unity Audio Mixer**, **Godot audio buses**.

## Mix

- Order of importance: voice, what threatens the player, what the player does, ambience, music. **Duck** the lower ones by 3-6 dB instead of raising the upper ones.
- Loudness over a long play session: about -24 **LUFS** on console, about -16 to -18 on phones and handhelds, **true peak** below -1 dBTP. For PC there is no fixed rule: choose one value and hold it. A **limiter** on the master as a safety net, not as a sound.
- Leave room: high-pass ambience and small sounds, cut where the voice sits. Separate sliders for master, music, effects, voice.
- Memory: stream long files, decompress short ones, mono for sounds with a place in the world.

## Check

Claude cannot hear. It can measure, and must say what is left for a person.

- Measure: clipping, loudness, silence at the start (delay), clicks at cut points, loop seam, left and right balance, offset between sound and frame (keep under 30 ms).
- `python scripts/sound_check.py hit.wav forest.ogg` prints level, clipping, loudness, silence at the start, cut ends and balance for each file (needs numpy, and ffmpeg for anything but WAV).
- **Phone test**, for games on phones, handhelds and laptops: small speakers play little below about 400 Hz, so a hit made of bass is gone there. Name the most important sound first, then what plays at the same moment, with the volumes the game uses: `python scripts/sound_check.py hit.wav forest.ogg --phone --gain 0 -12`. It takes the lows away and says whether the first sound is still the loudest. If not: pick or layer a real recording with more middle (crack, click, 1-4 kHz) or duck the others. More volume only moves the problem to headphones.
- Look at the waveform next to the frame times and confirm that every event lines up.
- Then ask the user to listen once with headphones and once with speakers, and name exactly what to judge.
