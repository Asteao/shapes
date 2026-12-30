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
  - Idea (2026-12-30): completing the rainbow allows creating a
    **white shape** — all the colours of light mixed together make
    white. That could open a whole other endgame with new colours
    beyond the wheel: black, bronze, silver, gold. No solid idea
    yet for how progression works past white, or how white is
    created (all six edges as a formula? mixing mixables of every
    colour?).

- [ ] **More forge formulas.** (2026-12-30)
  - The bot formula (three primary edges) is the only one. The
    wheel could support a formula for any combination of colours.
  - The obvious inverse: the three secondary edges (orange, green,
    purple) as a formula. Upgrade idea: improve the spawner —
    either tick faster, or add another slot to each column and
    activate a whole column so multiple shapes spawn at once. With
    bots in play, higher spawn volume helps progression further.
  - Timing catch: secondary edges only fill at the very end
    (secondary spawner hexagons arrive with the level 6 bootstrap,
    ~205 h cumulative; see PROGRESSION.md), so a secondary formula
    is an endgame reward, not a mid-game accelerator. A faster tick
    scales everything (bots move in ticks too) and reads as New
    Game+; an extra slot column only helps where the forge isn't
    the bottleneck (one conversion per tick at best).
  - If formulas should help the dull mid-game stretch instead, the
    ingredients have to be primary edges: single edges, or pairs
    (three pairs, so an upgrade could be bought three times).
    Candidate upgrades: +bot cap, bot carry 2 ticks → 1, +board
    cap, faster tick. A full formula tree could do both: pairs
    early, bot in the middle, secondaries at the end.
  - Needs a design idea first: which job formulas do next, and
    what each combination costs (edges consumed? plain hexagons of
    each colour fed, like the bot?).

- [ ] **Storage containers.** (2026-12-30)
  - A place to put shapes that don't count toward the page total.
    The container is a mix-free zone: shapes inside never merge up,
    so a bot programmed to deliver a particular kind of shape to
    the container banks them safely instead of them combining into
    higher shapes.
  - What it would solve: saving up is currently punished twice —
    intermediates count against the 64 cap (mixable saving in
    three colours needs ~102 intermediates, so it clogs
    structurally), and buffered shapes merge into kinds nobody
    fetches (plain hexagons becoming heptagons is what deadlocks
    the unattended 6-bot setup after ~5 h). Storage fixes both.
  - The tension: board-cap clogging and unclogging by hand are
    currently part of the game (2026-12-30), and unlimited
    mix-free storage removes that pressure entirely. Capacity
    limits, a late unlock, or one container per kind would keep
    some of it.
  - Open questions: how is it unlocked (a forge formula?), how
    much does it hold, one container or several, how do shapes
    come back out (drag out one at a time? bot destination and
    source?), and does a bot fetch from storage?
  - Not sure yet if it's useful or a good idea — just an idea for
    now.

- [ ] **Tasks / orders.** (2026-12-30)
  - Tasks ask for a random set of shapes/colours (a couple to a
    few dozen), consumed when fulfilled, rewarding small upgrades
    or points.
  - Could be useful as very-late-game content, especially with
    higher-level colours (white/black/metals) or prestige
    attributes giving shapes a sink once progression runs out.
  - The reservation: it feels a bit cheap. Tasks are too direct in
    giving the player a goal; everything built so far incentivises
    exploring the game's content, with mechanics tightly
    integrated and no labels. An external checklist cuts against
    that. If it happens, it would need to be diegetic (the forge
    asking? shapes being fed somewhere in-world) rather than a
    quest log.
  - Diegetic version (2026-12-30): **a shape that eats.** It shows
    its craving as a target icon in its middle, the same way a bot
    shows what it fetches — consistent, wordless communication.
    Feeding it the shapes it craves fills a gauge; when full it
    spits out some high-value shapes.
  - Why it could work where a quest log wouldn't: cravings vary,
    so the player has to tweak their bot fleet to accommodate the
    hungry shape — variance in the mid-game instead of one optimal
    pipeline. The rewards could speed up the long dull stretch
    after the bot fleet, and what it craves could gently guide the
    player through the mid-sections (craving a shape you haven't
    made yet is a hint, like the gaps in the bot radial menu).
  - Open questions: where does it come from (a forge formula?
    found?), how do cravings scale (sides/colours/attributes,
    counts), what does the gauge spit out, can bots feed it
    directly (destination: hungry shape), and does it ever get
    full and stop?
  - Origin idea (2026-12-30): it arrives unannounced while
    building the bot fleet — the 3rd or 4th bot the player crafts
    comes out looking different, a multi-coloured circle (or some
    other shape entirely). That's the hungry shape. A discovery
    moment in the existing vocabulary: same formula, different
    result, no explanation.
  - Output idea: not one refined shape but a **burst** — a huge
    number of shapes spawning all at once, derived from what it
    ate or a random set adding up to some large circle-equivalent,
    like a sudden +100 spawner ticks, growing the board beyond
    the 64 cap until the bots or player clean the mess back below
    it. The core satisfaction of the game is organizing a mess
    into a refined product; the hungry shape's output should feed
    that quality — it makes the mess, you refine it.
  - More open questions: does it count toward the 8-bot cap, can
    there be more than one (every Nth bot?), does the burst scale
    with what it ate, and what stops the board growing without
    bound if bursts stack?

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
