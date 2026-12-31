# Game design, feel, sound and UI

Contents: is it a game, goals and guidance, game feel, combat and action, difficulty and balance, mobile and touch, level design, puzzles, tension, story, sound, UI, testing.
Bold words are the terms to search for.

## Is it a game

Write down the **core loop** (what the player does every 30 seconds) and count the verbs. If "walk, press a key, read" covers most of it:

- Turn reading into finding: the fact is visible in the place, and the paper only confirms it.
- **Tactile interaction**: hold and drag for doors, cranks, chains, drawers; work with a rhythm; two hands busy means no torch.
- **Player deduction**: a board on which clues are linked by the player and wrong links are possible.
- Give each chapter one **new mechanic**, teach it safely, test it, then mix it with an older one (**introduce, develop, twist, conclude**).
- **Risk and reward**: optional places that cost light, time or noise.
- **Pacing curve**: tension, release, discovery. No two long dialogues in a row. The ending needs the hardest use of what was learned.
- **Meaningful choice**: an effect that is visible within minutes, not only in the last scene.

## Goals and guidance

- One current objective, one sentence, starting with a verb and naming the place: "Take the kettle to the stove". Advance it in the same moment in which the action is done.
- Separate required from optional visibly. When the player tries to leave early, tell what is missing. Never punish them for a hidden rule.
- **Signposting** and **leading lines** first (light, sound, path, colour), markers second. **Affordance**: what can be used looks usable, what cannot does not invite.
- **Onboarding** through small tasks in a safe place, one control at a time.
- Player always knows: where am I, why am I here, what do I do. After a scene change, show it within ten seconds.

## Game feel

- Input answer below 100 ms. **Input buffering**, **coyote time**, acceleration and braking curves.
- **Juice**: sound, small camera motion, particles and a changed state for every action. Light **head bob**, off switch included.
- Doors swing with weight, in time with their sound; they never trap or push the player and always reach fully open.
- Things picked up leave the world, are shown in the hand or inventory, and exist only once.
- Camera never enters walls: collision sphere, small near plane, authored cutscene paths tested against geometry.

## Combat and action

- **Hit stop** of a few frames, **screen shake** scaled to the hit (option to switch it off), flash, **knockback**, sound and particles at the contact point.
- Attacks have **anticipation, active, recovery**; enemies show a readable **telegraph** before damage.
- **Hitbox and hurtbox** kind to the player; **invulnerability frames** after a hit; **input buffering** and **cancel windows**.
- **Enemy roles** that ask for different answers. Limit how many attack at once (**attack tokens**).

## Difficulty and balance

- **Difficulty curve** with rest after each peak. New threat alone first, then combined.
- Record where players die, quit or hoard (**playtest telemetry**, or notes by hand). Change numbers from that, one at a time.
- Keep numbers in data files. Check the **economy**: sources, sinks, time to each unlock, one strategy that beats all others.
- **Assist options** (speed, damage, aim) change challenge without removing content.

## Mobile and touch

- Touch targets about 9 mm or more; controls inside the **safe area**, clear of thumbs and notches.
- **Floating joystick**, few buttons, taps in place of precise drags; test on a small phone in the hand.
- Survive interruption: pause and save on focus loss. Short sessions, resume at once.
- Heat and battery: **frame limit** (30 or 60), measure after ten minutes on the device.

## Level design

- **Landmarks**, **sight lines**, **loops** that return to a known place, **prospect and refuge**, **gating** by key, light or knowledge.
- **Blockout and metrics** first: door width, step height, jump and reach. Keep paths clear of trees, pumps and props.
- Change of scale and light between places. A map can be used again at another hour, in other weather or in another year when something in it changed.

## Puzzles

- The clue lies on the way, is readable, and is understood before the lock is met or shortly after. Three hints of rising clearness (**hint ladder**) after failures.
- The solution follows from the world, not from the mind of the author. A tester who does not know it has to explain why it was right.
- After solving: strong feedback, a visible change, and a clear next goal.
- Never softlock: test leaving, saving, loading and doing steps in another order.

## Tension and horror

- **Anticipation over jump scares**: sound first, then a trace, then a silhouette, then contact. Long quiet makes the loud moment.
- Things that changed while the player looked away. Safe room rules, broken once.
- **Stealth**: visible **vision cone** logic, hearing by surface and speed, states patrol, suspicious, search, chase, return, with clear sounds for each; places to hide; tools to distract. Fair capture with a near **checkpoint**.
- **AI director**: keep the threat near but not on top of the player, and relax after a chase.

## Story

- Suspense: the player knows a question, not the answer. Documents have a writer, a reader and a reason, and they leave out what both knew.
- **Show, do not tell**, **foreshadowing**, **planted clue and payoff**, **unreliable narrator**. Each scene changes what the player wants to know next.
- Dialogue: short lines, interruptions, different voices, each speaker wants something. Let the player skip a line, never the meaning.

## Sound

See `references/sound.md`. In short: real recordings only, never generated noise; variation; layered ambience; silence is an instrument.

## UI

- Fonts, frames and icons from the world of the game. Avoid the default look: rounded boxes, neon gradients, equal cards, dark bars behind everything.
- Clear hierarchy: one thing large. Text readable on bright and dark (soft shadow), also at small resolution and on TV distance.
- **Diegetic UI** where it helps, never where it hides information.
- Settings: resolution, window mode, frame limit, vertical sync, quality presets and single options, upscaling, field of view, sensitivity, head bob, motion blur, subtitles with size, separate volumes, key mapping. Hide or explain options that have no effect at the moment.
- **Accessibility**: colour is never the only sign, hold or toggle, contrast, no required fast flashing.

## Testing

- A scripted player for story progress and dead ends; a second one that walks with real input to find blocked paths; random keys on every screen.
- Hand test for the first ten minutes with a person who knows nothing. Write down where they stop, and do not help.
- Look for: double objects, prompts through walls, objectives that stay, text cut off, saved game from the middle of an event, every door from both sides.
