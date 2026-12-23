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

## Also open

- [ ] Spawner shapes merging up: two spawner circles merge into a
  spawner triangle, which slotted would permanently produce triangles.
  Intended endgame progression, or an exploit to prevent?
- [ ] A stocked non-spawner shape in a spawner slot is consumed when
  rolled, leaving an empty slot and a slower spawn rate until restocked.
  Keep, or should something refill it?
- [ ] Discoverability: no labels or hints for the dice, hex forge, and
  trash buttons. Fine for the author, opaque for a first-time player.
- [ ] A hexagon placed in the forge via the closed button can't be
  retrieved without converting it (pressing the pulsing button is the
  conversion step). Long-press to open the panel without converting?
- [ ] Delete the merged `rng` branch, or keep it as a souvenir?
