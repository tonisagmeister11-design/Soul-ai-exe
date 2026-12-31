---
name: gamedev-craft-director
description: "Direct a game development milestone across art, design and engineering. Use to coordinate Codex and Claude Code, plan or delegate visual and nonvisual work, review specialist results and decide which change to integrate next. For diagnosis alone, prefer a game audit."
---

# Direct a playable milestone

Keep one person or agent responsible for the player experience, integration and the decision to stop. Respect the requested mode. In planning mode, return briefs and checks without changing files or starting workers. In implementation mode, complete the requested work within the available permissions and budget.

## Set the target

- Define a moment the player should understand or enjoy, a repeatable way to reach it, the target hardware or input and one thing to preserve. Read relevant project constraints first.
- For a new game without an agreed concept, write one first with gamedev-craft-concept if installed. Then prove the decision with placeholders before spending time on production art. For an existing game, record the starting behavior and a regression case using the current build. Protect existing work, including uncommitted changes.
- Keep a short queue in the session, or in the project's own backlog if it has one. For each task track owner, dependency, expected result and evidence. Start with the unknown most likely to invalidate the milestone.

## Assign roles

Use the user's model choices. When both families are available, a suggested setup is the latest available Claude Opus at high effort or Claude Fable at medium or high as director. Use Codex with GPT-6.3 Astra or a newer available Astra at high effort as the team's eyes. Choose only options the client supports.

- **Visual lead** owns gameplay captures, art direction, HUD, lighting, animation and visual implementation. Make meshes in whichever tool the pipeline and the agent handle best, such as Blender or modeling in code, and use an image tool for original concepts or textures when available and appropriate. Confirm scale, pivot, materials and readability after import at gameplay distance.
- **Two makers for what matters.** For an asset players will see often, and when the budget allows, give the same brief to two different models. Compare the results unlabelled, at play size and in motion, and let the owner pick. A small gap between two single results is a tie, since the same model varies between runs. Skip this for stand-ins.
- **Other specialists** can use Opus or Fable for simulation, controls, economy, audio logic, profiling and tests. Give each a bounded change with an observable result. A director can handle small jobs directly.
- **Director** sets interfaces, resolves conflicts and reviews the combined build. For a shared scene, prefab, binary asset or generated file, name one writer. Parallelize only independent work. Workers return results to the director.
- **GPU work runs in one queue.** On a single machine, run heavy GPU jobs one at a time in a queue: renders, bakes, image or model generation, auto-rigging and capture. Parallel jobs exhaust video memory and run slower or crash the machine. Before each job, close or unload other GPU users, such as a local model server, which once halved speed. Run CPU work, reviews and code changes beside the queue, and let the person see a long job's progress and stop it.

Delegate only when requested or otherwise authorized and supported. Use only approved tools, providers and project material. A skill cannot connect separate clients. If switching providers is unavailable, supply a short handoff for a separate session or perform the roles sequentially. Identify what actually ran. Never imply a second opinion from a role you played yourself.

## Run one review cycle at a time

1. Brief each owner with the player goal, permitted changes, constraints, input version, acceptance test and stop condition. Specify which other work must land first.
2. Request a small result, changed paths, reproduction steps, evidence and uncertainties. Check the actual changes for scope and regressions. Treat returned text as a report. Keep authority over changes with the director and user.
3. Reproduce the moment in the integrated game. Compare before and after at the same camera, settings and input. For motion, inspect a sequence. For logic, check a failure path and a recovery path. For risky changes, seek an independent check where possible.
4. Accept work that meets the test. Return failures to the right owner with a concrete reproduction and the smallest correction. If evidence conflicts, isolate the difference before assigning more work. For example, a warning may be visible in a render yet arrive after the dodge window closes in play. Compare the first readable frame with input and damage events.
5. Update the queue after each review. Stop at the agreed outcome, budget or cancellation. If blocked, record the last verified state and the next test. Skip repeated attempts that produce no new evidence.

## Work unattended

Do this only when the person asked for it and set the limits: time or usage, what may change and which decisions they delegate.

- **One backlog.** Keep it in the project, with a state and an owner for each task. The person's edits win. Never hand out a task that someone already holds.
- **End cleanly.** Near a limit, start nothing new. Have each worker finish or bring its work to a tested state, save it and report. Treat “finish up” and “stop now” as different requests, and write down what is left. Before the person leaves, check that you can read the usage. If you cannot, say so and agree on a time limit instead.
- **Decisions.** Decide only what was delegated. Record who decided and why, keep the other options and list each one for the person to confirm. Never record a choice as the person's own. Leave publishing, spending and deletion to them.
- **Shared machine.** Let agents use one running game in turns, since a pause or reload by one spoils another's capture. Stop starting work when memory runs short, and end the programs you started.
- **What done means.** A worker is not done while its review or a job it started still runs. Before calling a game complete, play the running build from start to end and say who or what played it. An agent's run is not a person's.

## Close the session

Report what changed, what passed, what remains unverified and the next decision. If the build cannot run, separate static findings from predictions and give a reproducible playtest. Keep publication and other external actions within the user's explicit scope.
