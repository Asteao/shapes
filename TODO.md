# Shapes TODO

Ideas for improvements where the implementation (or whether to do it at
all) isn't settled yet. Rough notes are fine — the point is to capture
the idea and the thinking around it before it evaporates.

## Open design questions

- [ ] **What should happen when a spawner hexagon goes into the hex
  forge?** (2026-12-23)
  - Right now it converts into a spawner circle, exactly like a regular
    hexagon — the fact that it was already a spawner counts for nothing,
    which feels wrong for something that expensive to make.
  - One idea: a higher tier of circle, e.g. a "spawner+" that spawns
    spawner shapes. Rejected: it just makes a boring, self-repeating
    game loop, and that's not a direction worth pursuing.
  - Whatever it does should feel *significant* — a moment, not a
    slightly better version of the same thing. Implementation unknown;
    needs a design idea first.

- [ ] **A downgrade mechanic.** (2026-12-23)
  - Some way to turn a shape back into a lower-sided shape.
  - One idea: modify the spawner slot behaviour so a plain shape stocked
    in a slot downgrades instead of being consumed when rolled. Not sure
    it's a great idea — it changes a behaviour that currently teaches
    the player something (see "Decided" below).
  - Would only work on plain shapes, not spawner shapes.

## Decided / intentional

Things that look like open questions but aren't — recorded so they don't
keep getting re-raised.

- **Spawner shapes merging up is intended progression.** Two spawner
  circles merge into a spawner triangle; slotted, it permanently
  produces triangles, and so on up the shapes. That's the upgrade path.
- **A non-spawner shape in a spawner slot being consumed is intended.**
  If a player experiments and stocks a plain shape, watching it get used
  up demonstrates that plain and spawner shapes aren't the same, and
  that the slots can be manipulated.
- **No labels or hints, on purpose.** The player is meant to experiment
  and discover the mechanics through observation. The feedback is in the
  game itself: spawner slots highlight when rolled, the hex icon pulses
  when the forge is ready, and so on.
- **No way to close/retrieve from the forge with a hexagon in it is
  fine.** Pressing the pulsing button converting it is acceptable; not
  something to solve.
