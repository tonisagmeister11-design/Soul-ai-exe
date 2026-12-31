---
name: gamedev-craft-controls
description: "Build or repair game input mappings, input buffers, contextual actions, remapping, focus changes and conflicts with device, platform or browser shortcuts."
---

# Follow intent from input to outcome

**Starting fresh.** List actions by context, including cancel, pause, recovery and alternatives to simultaneous inputs. Define press, hold, release, repeat and toggle behavior where these differ. Use the project's action map so prompts, remapping and gameplay agree.

**Existing game.** Record a failing sequence with device, active context, focus, raw event, mapped action, consumption, simulation tick, eligibility and outcome. Check whether the platform intercepted it before changing movement code.

## Build it

The starting points below come from released games. Treat each number as a default to tune against your own measurements, not a target.

- **Actions, not keys.** Map raw events to named actions with held, pressed and released sets. Clear pressed and released only after a rules step has read them, so a tap shorter than a frame survives. In a frame with no rules step, carry presses to the next one. In a frame with several steps, deliver each press once. A menu that runs every frame clears its own presses every frame, or a fast display reads one press twice.
- **Ownership.** Let the interface see an event first. A key it used is spent and stays spent while held. Release everything on focus loss or a hidden tab. On entering a menu, mark held keys as spent except movement.
- **Buffer.** Store a press as an action with a time left on the rules clock and retry it each step until it is eligible, then spend it once. Start near 0.13 to 0.16 seconds. If the remaining cooldown is longer than the buffer, refuse the press at once with a reason the player can read. An evasive action may replace another buffered press, never the reverse.
- **Browser hosts.** Keep keys the browser acts on itself unbindable, such as Ctrl or Meta combinations, function keys, Tab and Escape. Prevent the default only for keys the game uses. Where a browser claims a combination, such as Shift with the right button, default the affected action to a toggle. After Escape leaves fullscreen, ignore a second Escape within about 300 ms.
- **Bindings and devices.** Repair the map after every change so each action has a key and no key does two jobs in the same context. Start with a radial dead zone near 0.2 and a soft curve, and menu repeat at about 0.34 seconds, then every 0.11. Treat two presses within about 30 ms as one chord. Avoid combinations that need more simultaneous keys than common keyboards register.
- **Take it back.** Where a misplaced piece can block the player, let one press undo the latest. Give undo-all its own visible action, not only a hold on the same key. Return the cost of a piece that has not been used yet, and decide what a used one returns. Leave undo out where commitment is the decision or the move revealed something.
- **Press instead of hold.** Offer a press-once option for every hold that is not itself the decision. The next press of the same action, focus loss or a change of context ends it. Turn the press into a hold before the rules read it, so replays and tests stay the same. Where the length of the hold is the choice, such as jump height, say so in the option's description and leave it.

When asked to implement, make the smallest change that works and add these deterministic cases as automated tests if the project has a test runner: a tap within one frame, one press across several steps, focus loss while held, a rebind that collides and, where these exist, an undo that returns the cost of an unused piece and nothing extra for a used one, and a press-once hold that ends when it should. Then run the checks in the last section and return the change with its evidence.

## Resolve the conflict

1. If input never arrives, reproduce on supported hardware or runtimes. Offer another binding, a visible control or a toggle where the host reserves a shortcut. Keep operating-system escape paths intact.
2. If the event reaches the wrong place, give the active menu or gameplay state explicit ownership. Consume one confirmation once. Clear stuck holds on focus loss and handle reconnect without replaying old presses.
3. If an eligible action loses to an incidental direction, define priority at the relevant boundary. A wall jump can take its initial direction from the contact normal while allowing steering afterward. Preserve intentional advanced moves.
4. If timing is the problem, measure when input arrives relative to eligibility. Buffer only the intended action for a bounded interval, consume it once and clear it on incompatible state changes. Use turn or beat boundaries where appropriate.

## Acceptance

Replay a tap, hold, release, overlapping action and rapid context switch. Include a remapped binding, focus loss while held, and the actual target platform. For browsers try fullscreen exit and native context-menu shortcuts in supported browsers. Report the failing stage, the precedence rule and any device you could not test.
