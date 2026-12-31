---
name: gamedev-craft-shipping
description: "Plan scoped game production work, asset records, build checks, independent feature review, decision records, player-facing release notes, trailers, share images and store text. Use when preparing a milestone or launch, or handing a feature across contributors."
---

# Ship a change players can verify

**New milestone.** Name one outcome visible to a player, the platforms affected and the smallest demonstration that would prove it. Identify shared contracts such as saves, input actions and event names before dividing work.

**Existing release.** Compare against the last supported build or an identified baseline. Separate intended changes from incidental differences. Identify persistent data, compatibility risks and the recovery plan before applying migrations.

## Build it

The starting points below come from released games. Treat each number as a default to tune against your own measurements, not a target.

- **No placeholder features.** Fail a test when a data row, such as a power, perk or listed number, has no behavior behind it. Build or remove listed features rather than hiding them.
- **Asset records.** Keep a record beside each asset with source, license, tool, model or seed where relevant, parents, who picked it and a hash. Generate the asset table and credits from those records and edit only the records. Strip development-only records from the build.
- **Decision records.** Besides the fields under Coordinate ownership, note who decided, the evidence and the sources read.
- **Routine checks.** Type check where the language allows, and build. Check the interface at a small, a common and a large screen size. Run the tests for touched files while working and the whole suite before a commit. Arrange one fresh review per implementation rather than per step.
- **Launch material.** Capture real play from the build that ships, with debug tools off, and open the trailer with play rather than a logo. Make it readable without sound. Prepare a share image that still reads as a thumbnail and store text that promises only what the build does. Check size, length, format and any disclosure of AI-made content against each platform's current rules, and confirm the rights to all music, fonts and art. Keep sources and the capture script so the material can be made again after an update. Let the owner publish it.

When asked to implement, make the smallest change that works and add these deterministic cases as automated tests if the project has a test runner: every referenced asset ships, every event and achievement matches the platform's list, if it has one, and every data row has a rule behind it. Then run the checks in the last section and return the change with its evidence.

## Coordinate ownership

1. Give each work item a scope, owned files or systems, inputs, observable acceptance test and named integration point. Sequence edits to shared schemas or generated files. When working solo, keep the same boundaries between implementation and review. Planning assignments does not authorize delegation.
2. Record consequential decisions with date, constraint, alternatives, chosen trade-off and a reason to revisit. For example, reserve an established color for quest objectives and distinguish item tiers by shape. Capture why the choice matters to later work.
3. Design an independent check from the player's goal. Have a reviewer use the packaged build without a guided route when available. Otherwise replay from clean state with a separate checklist and describe it as a self-check. Include one adverse case and one unaffected path.
4. For persistent state, use disposable copies of supported old saves. Check upgrade, interruption, repeat load and the documented rollback or restore path. Never test a destructive migration against the only copy.

## Communicate the result

Separate verified changes, unresolved risks and checks that still need a device or reviewer. Write release notes in terms of what the player can do or notice. “The gate reopens after a retry” is useful when that path has passed. Include required player actions and affected modes. Omit unverified promises and internal implementation detail. Leave publishing to an explicitly authorized release step.
