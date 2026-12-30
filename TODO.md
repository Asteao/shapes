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
  - Update (2026-12-30): bots shipped, and they push the wall back
    but nowhere near far enough. They remove the forge-interaction
    friction, but a 9-sided spawner shape embodies 40,320 spawner
    circles; a balanced 6-bot setup makes one per colour every 9
    seconds, so ~101 hours to a 9-sided spawner (~34 focused on one
    colour), with nothing new unlocking along the way. The stretch
    after the bot fleet is the next challenge to tackle: shorten the
    road to 9-sided spawners and mixable shapes, or put new
    decisions/unlocks along it. (The board cap clogging the pipeline
    is not the concern — unclogging by hand is part of the game.)
    Calculations/simulations 2026-12-30: mixable is actually
    reachable in ~24 h cumulative via 8-sided slots (not 9-sided),
    and a first secondary circle ~43 h. Spawner+mixable shapes now
    spawn mixable shapes (2026-12-30), so the endgame bootstraps
    from the first mixable hexagon (~205 h cumulative) and rainbow
    lands ~210 h instead of ~700 h. Full level-by-level write-up
    and times table in PROGRESSION.md.

## Decided / intentional

Things that look like open questions but aren't — recorded so they don't
keep getting re-raised.

- **Spawner shapes merging up is intended progression.** Two spawner
  circles merge into a spawner triangle; slotted, it permanently
  produces triangles, and so on up the shapes. That's the upgrade path.
- **A spawner slot produces copies minus the spawner attribute.**
  So a spawner+mixable shape spawns mixable shapes (2026-12-30).
  The first one is deep (~205 h cumulative via a mixable hexagon)
  but bootstraps the endgame; see PROGRESSION.md level 6.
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
