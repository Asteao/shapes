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

- [ ] **New colours by mixing.** (2026-12-23)
  - Introduce colours beyond red/blue/yellow, achieved by mixing two
    different colours. The mechanic can't be as simple as two
    differently-coloured shapes touching.
  - Idea: a new **"Mixable"** attribute, shown with a spiral pattern.
    When two mixable circles of different colours touch, they spawn a
    regular circle of the mixed colour, per the colour wheel
    (red + blue = purple, blue + yellow = green, red + yellow = orange).
  - Getting a mixable shape: when a merge would produce a 12-sided
    shape, it instead produces a mixable circle of that colour. A
    12-sided shape already looks close to a circle, so the wrap-around
    reads naturally.
  - Tertiary colours should be allowed, but the total number of colours
    stays limited. How second-level mixing works needs more thought.
  - Mixable should not combine with spawner — but a shape could still
    end up with both attributes, and that case has to be accounted for.
  - In a spawner slot, any shape that isn't a spawner should pop out
    just like plain shapes do now (mixable included).
  - New colours should show in the stats.
  - Both mixable circles are consumed when they mix.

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
