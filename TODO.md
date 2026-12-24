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
  - Needs a design idea first. Whatever it is, it sits on top of the
    edges being purely visual (see "Decided" below).

- [ ] **A downgrade mechanic.** (2026-12-23)
  - Some way to turn a shape back into a lower-sided shape.
  - One idea: modify the spawner slot behaviour so a plain shape stocked
    in a slot downgrades instead of being consumed when rolled. Not sure
    it's a great idea — it changes a behaviour that currently teaches
    the player something (see "Decided" below).
  - Would only work on plain shapes, not spawner shapes.

- [ ] **The forge wall: spawner upgrades past hexagon are
  interaction-bound.** (2026-12-23)
  - The forge only converts a plain hexagon into a spawner circle.
    A plain 7-sided (or higher) shape cannot be converted, so every
    higher spawner shape is built by forging hexagons into spawner
    circles and merging those up from scratch.
  - Spawn-time maths says the milestones are reachable (first hex
    ~18 min, first spawner hex ~2 h, first mixable ~6 h of perfect
    active play), but counting forge interactions breaks it: ~121-167
    forges for a first spawner hexagon, 720 for one spawner
    heptagon slot, ~121,000 for the spawn-optimal mixable path, and
    ~10.9 million for three primary hendecagon slots on the rainbow
    path. Each forge is a drag plus a press, before merge drags.
  - So mixable shapes, secondary colours and the completed rainbow
    forge are currently theoretical milestones. If they should be
    humanly reachable, the forge needs to generalize somehow: accept
    higher shapes and convert them into higher spawner shapes (with
    some conversion loss), batch conversion, or similar. Needs a
    design idea first.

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
- **Forge edges are purely visual.** Filling in an edge by forging a
  spawner hexagon is a visual upgrade and a hint that colours can
  mix — no mechanical function hangs off individual edges. (What
  completing all six does is the open question above.)
