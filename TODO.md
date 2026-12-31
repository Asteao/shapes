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
  - A small slice shipped 2026-12-31: a shape bank row at the
    bottom of the stats panel, one slot per seen colour lined up
    with its stats column, storing a single shape of that colour
    out of reach of bots and merging — so the player
    can never lose their last hexagon source and soft-lock
    spawner production. (First tried on the forge edges; it
    looked like it should do something grander than be a bank.)
    Manual deposit/retrieve only; broader storage stays open.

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
    that. If it happens, it would need to be diegetic rather than a
    quest log. The diegetic version shipped as the hungry shape
    below.

- [x] **The hungry shape.** (designed, built, playtested and
  shipped 2026-12-30)
  - A shape that eats. It shows its craving as a target icon in
    its middle, the same way a bot shows what it fetches —
    including attributes, exactly as bots show them. Consistent,
    wordless communication.
  - **Origin:** forging a bot goes wrong somewhere between the
    3rd and 6th bot, and it **consumes an existing bot** as part
    of itself. Once the player has 2 bots, crafting the 3rd: if
    an existing bot is programmed with the forge as its
    destination, that bot is consumed into the hungry shape. If
    the player forges 5 bots with none of them using the forge as
    a destination, the 6th randomly consumes one of the first 5,
    leaving 4 bots and 1 hungry shape. That gives the player some
    (unknowing) control over when it arrives, while guaranteeing
    it eventually if they keep crafting bots. The consumed bot's
    program is gone — part of the cost.
  - **Appearance:** an outline of a tri-coloured **6-pointed
    star** — almost a combination of two bot triangles, which is
    what it is: the newly forged bot plus the consumed one.
  - **Existence rules:** only ever one (its own cap of 1); it
    does **not** count toward the 8-bot cap, so the fleet can be
    recrafted back to 8 alongside it. The player cannot move it,
    trash it, or put it in the trash slot. A reset removes it
    (and the bot count toward its origin starts over).
  - **Movement:** it wanders the page randomly and very slowly,
    including offline. Slow enough that a bot dropping a shape
    where it was a few ticks ago is still within merging range.
  - **Menu:** a sequence of shapes it wants to eat, randomly set,
    **4 to 12 shapes**. Eating through the sequence fills the
    gauge. When the menu is generated, a **reward** is generated
    at the same time. It digests for **2 ticks** after each shape
    and **8 ticks** after a burst; while cooling down its centre
    is empty and it will not eat. The next menu is generated only
    after the burst cooldown expires, so slot changes made while
    cooling down shape it.
  - **Visibility:** both the menu and the reward are **hidden**.
    The only things shown are the next shape it wants (the
    craving icon) and how far along the menu you are. The gauge
    shows progress by **number of shapes**, not their value —
    each craving fills an equal segment. The gauge surrounds the
    shape as a highlight on its outline; when full, the shape is
    fully highlighted. You feed it on trust that it pays out.
  - **What it can crave:** menu colours come from the spawner
    slots, weighted by slot count (all-red slots give an all-red
    menu; two red/one blue gives roughly 2:1 red). Sides and
    attributes come only from what the player has already seen,
    using the `seen` tracking, with the affordability gate below
    keeping absurd shapes out until production is genuinely there.
  - **Attributes:** cravings include attributes, carefully — be
    cautious about when high-value attributed shapes start being
    asked for, and account for the base cost of the attributes
    in the costing.
  - **Costing and ratio:** every shape has a cost based on the
    number of plain circles it takes to merge into it (a plain
    shape with s sides embodies (s-1)! circles), plus attribute
    base costs. The reward's total cost is higher than the
    menu's input cost by a ratio, tuneable, initially somewhere
    in **1.5–2×**.
  - **Reward / burst:** derived from what it ate, **downgraded
    but multiplied** — not one refined shape but a burst of many
    shapes spawning all at once, growing the board beyond the 64
    cap until the bots or player clean the mess back below it.
    The core satisfaction of the game is organizing a mess into
    a refined product; the hungry shape makes the mess, you
    refine it. The burst may include spawner and mixable shapes.
    Shapes fly out in all directions at random speeds, like the
    forge launch but with a much higher speed/distance range so
    they fly farther.
  - **Feeding interaction:** feels like merging — a shape dropped
    within merging distance of the hungry shape is consumed (if
    it matches the craving). A bot programmed with the hungry
    shape as destination drops its shape at the hungry shape's
    current location. When a cooldown starts, every feeder bot's
    program resets (dropping anything carried), and a feeder
    cannot be programmed until the cooldown ends — feeding is a
    per-craving setup decision. If a bot is programmed to send a shape it
    isn't craving, the shape just drops there and slowly grows a
    moving pile — an improperly programmed bot makes a mess.
    Wandering into a craved shape and eating it on contact is
    possible but rare.
  - **Eating animation:** the shape shrinks and gets sucked into
    the centre of the hungry shape; the hungry shape pulses as
    it eats.
  - **Offline:** it wanders and gets fed by bots during offline
    ticks, but if a burst would happen offline it **waits for
    the player to be active** before releasing the shapes.
  - **Why it works:** cravings vary, so the player tweaks their
    bot fleet to accommodate it — variance in the mid-game instead
    of one optimal pipeline. The rewards speed up the long dull
    stretch after the bot fleet, and cravings guide the player
    through the mid-sections. Martin's first playtest verdict:
    "it feels great" and it immediately changed his play style.
    Completed bursts are counted in the stats overlay (star
    column, shown only after meeting it).
  - **Budget caution (2026-12-30 calculation):** by bot #3–6,
    spawner-hexagon slots produce ~144,000 plain-circle
    equivalents an hour, so a menu of plain hexagons is worth
    seconds of production and even a 2× payout would be
    invisible. The budget is the real lever, not the ratio: a
    menu representing 15–30 minutes of production is
    36,000–72,000 equivalents. Attribute base costs (spawner
    shapes) are one way the budget scales. Burst size
    follows: 2× a 72,000 menu paid as plain hexagons is 1,200
    shapes; paid downgraded-but-multiplied needs care about
    which end of that the burst lives at.
  - **Menu budget anchor (decided 2026-12-30): slot production
    rate.** Budget = 25 minutes of what the spawner
    slots produce, in plain-circle equivalents. Scales
    automatically with the player's stage and can't be abused —
    downgrading your spawners just gives a cheap menu with a
    smaller reward. Encourages active play: filling a sequence
    every 20–30 minutes means rewards land faster; offline play
    still progresses but bursts come less often (and wait for
    the player anyway).
  - **Acceptable cravings (decided 2026-12-30):** two gates —
    experienced (colour/sides/attributes each in `seen`, like
    the bot menu) and affordable (no single craving over about
    half the menu budget). The affordability gate solves the
    secondary-mixable-hexagon problem for free: it costs ~4.8B
    equivalents and never fits a budget until production is
    genuinely there.
  - **Attribute costs (decided 2026-12-30):** embodied cost, no
    arbitrary multipliers. Spawner circle = 120 (what a plain
    hexagon forges into), spawner s-sided = 120 × (s−1)!;
    mixable circle = 39,916,800, mixable s-sided = that × (s−1)!.
    Attributed cravings enter menus only when the budget can
    afford them.
  - **Downgrade rule (decided 2026-12-30):** each eaten shape
    returns as several copies one level down, colour and
    attributes preserved. Downgrading s → s−1 divides value by
    (s−1), so at ratio 2 a hexagon returns 10 pentagons, an
    octagon 14 heptagons, a hendecagon 20 decagons; circles
    return ratio-many circles. Burst size is bounded by menu
    length: at most ~240 shapes (12 hendecagons), typically far
    fewer — big enough to blow past the 64 cap, not unmanageable.
  - **Ratio (decided 2026-12-30):** start at **2×**, tuneable.
    Craving rotation, bot reprogramming and burst cleanup are
    real friction, so effective acceleration lands well under 2×.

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
    lands ~210 h instead of ~700 h. The hungry shape shipped
    2026-12-30 as the first answer to the dull stretch: slot-budgeted
    menus, cooldowns and feeder resets add decisions and a 2x burst
    accelerator, but its long-run effect on the times below still
    needs playtest measurement. Full level-by-level write-up and
    times table in PROGRESSION.md.

## Decided / intentional

Things that look like open questions but aren't — recorded so they don't
keep getting re-raised.

- **Shapes always look the same.** Performance work may change how
  shapes render, but the change applies at every board size — never
  a different look past a shape-count threshold. (2026-12-31, after
  a crowded-board shadow drop proved jarring and was reverted.)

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
- **Any press on a bot pauses and programs it.** Tap, hold or
  drag all open the radial menu for idle and working bots alike;
  dismissing without reprogramming resumes the current action.
  Carried shapes are pointer-transparent so they never block taps
  on the bot underneath. (2026-12-30, with the hungry shape.)
- **Forge edges: primaries are the bot formula, secondaries are
  visual.** Filling in an edge by forging a spawner hexagon is a
  visual upgrade and a hint that colours can mix. The three primary
  edges additionally form a formula: with all three filled, feeding
  a plain hexagon of each primary into the temporary slots and
  spinning the wheel forges a bot shape (consuming the edges), which
  can be programmed to fetch and move shapes. The secondary edges
  have no mechanical function yet. (What completing all six does is
  the open question above.)
