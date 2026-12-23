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

- [ ] **Game state import/export.** (2026-12-23)
  - Let the player export their save and import it back — for backups
    and moving between devices/browsers, since state currently lives
    only in one browser's localStorage.
  - Open questions: file download/upload vs copy/paste text? Where in
    the UI (the menu next to Reset)? Import should validate and confirm
    before overwriting the current game, and handle older save versions
    the way load-time migration already does.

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
