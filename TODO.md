# Shapes TODO

Ideas for improvements where the implementation (or whether to do it at
all) isn't settled yet. Rough notes are fine — the point is to capture
the idea and the thinking around it before it evaporates.

## Open design questions

- [ ] **What happens when all six forge edges are filled in?**
  (2026-12-23)
  - Forging a spawner hexagon now fills in its colour's edge of the
    forge outline (primaries, plus orange/green/purple between them).
    That settled the old "spawner hexagon in the forge" question, but
    moved it: completing the full hexagon should presumably be a
    moment of its own.
  - Needs a design idea first. The three primary edges now have a
    function (the bot formula, below); the secondaries are still
    purely visual, and whatever completing all six does sits on top
    of that.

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
- **Forge edges: primaries are the bot formula, secondaries are
  visual.** Filling in an edge by forging a spawner hexagon is a
  visual upgrade and a hint that colours can mix. The three primary
  edges additionally form a formula: with all three filled, feeding
  a plain hexagon of each primary into the temporary slots and
  spinning the wheel forges a bot shape (consuming the edges), which
  can be programmed to fetch and move shapes. The secondary edges
  have no mechanical function yet. (What completing all six does is
  the open question above.)
