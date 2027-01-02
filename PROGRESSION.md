# Shapes progression

How the game currently unfolds, level by level: what the player is
doing, what unlocks, and where the loop stops being interesting.
Written 2026-12-30, after bots and the hungry shape shipped to
main; updated 2026-12-31 for mixable wrapping at 10 sides
(was 12), which compresses levels 4-6 dramatically. Times are rough lower bounds from the spawn maths (perfect
play, no board-cap stalls, and mostly pre-hungry-shape); real play
is slower, and the hungry shape's long-run acceleration still
needs measuring.

## Level 1 — First hexagon (~18 minutes)

- **Doing:** merging by hand. Two circles make a triangle, three
  triangles a square, and so on up to the first plain hexagon
  (120 circles' worth of merging in one shape).
- **Feel:** working towards something visible. Every merge is a
  small step up a ladder the player can see the top of.
- **Unlocks at the hexagon:** two mechanics at once — the forge
  wheel (spin a hexagon to convert it) and spawner shapes (the
  converted circle, slotted, permanently produces circles).

## Level 2 — Spawner hexagons (~2 hours)

- **Doing:** the merging loop repeats, but it gets easier as it
  goes. Spawner triangles produce triangles, spawner squares produce
  squares; each slot upgrade pays for itself in about 18 minutes
  and the board fills with bigger shapes faster and faster.
- **The ramp:** forge interactions climb with production. Early on
  forging is occasional; by the time spawner shapes are large, the
  player is at the wheel constantly, converting every hexagon the
  slots produce. The forge goes from a treat to a chore — but a
  chore with a visible payoff: each primary spawner hexagon forged
  fills in an edge of the wheel.
- **Unlocks at three filled primary edges:** the wheel grows the
  temporary formula slots, and feeding a plain hexagon of each
  primary and spinning forges the first **bot** — the biggest
  feature in the game so far.

## Level 3 — The bot fleet

- **Doing:** with spawner production behind them and a bot cleaning
  up, the player can push through the constant forging and get back
  to merging, or keep forging and let the bot sort the mess. The
  obvious next move is more bots: the whole process re-gears around
  producing spawner hexagons and pumping out bots until the cap of
  8, or until the workflow feels finished.
- **Feel:** designing a little factory. Programming bots, chaining
  them (hexagons to the forge, circles to piles), and watching the
  pipeline run is a new kind of play, not just faster merging.
  Unclogging the board when piles of intermediates hit the shape
  cap is part of the game here, not a failure state — the player
  tidies, the pipeline restarts.
- **Unlocks along the way:** forging a bot goes wrong somewhere
  between the 3rd and 6th bot and consumes an existing bot to
  create the **hungry shape**: a wandering tri-coloured star with
  a hidden 4–12-shape menu budgeted at ~25 minutes of slot
  production, menu colours drawn from the spawner slots, 2-tick
  digestion after each shape, 8 ticks after a burst, feeder-bot
  programs resetting whenever a cooldown starts, and a 2x
  downgraded-but-multiplied burst past the shape cap. It turns
  the factory from a fixed pipeline into something the player
  keeps retuning.

## Level 4 — Mixable shapes and secondary colours

- **Mixable:** merging nine 9-sided shapes wraps to a mixable
  circle (wrap moved from 12 to 10 sides on 2026-12-31: the grind
  was too long even with the hungry shape, and 10/11-sided shapes
  are hard to tell apart at icon size). A mixable circle embodies
  362,880 plain circles — 110x cheaper than at wrap-12.
- **Cheap route:** three same-colour hexagon slots spawn the 3,024
  hexagons for a mixable in ~50 minutes; or build 7-sided slots
  (1.8 h focused) and spawn 504 heptagons in 8 minutes. First
  mixable lands ~6-7 h cumulative, just after the bot fleet.
- **Secondary colours:** two mixable circles two steps apart on
  the colour wheel mix into a plain circle of the colour between
  them. Repeating the mixable route in a second colour puts the
  first secondary circle at ~8-9 h.
- **The old wall is gone.** At wrap-12 this level was a 34-hour
  grind to a 9-sided spawner with nothing unlocking; now 9 is the
  largest shape that exists, nothing needs a 9-sided spawner, and
  8-sided slots are the endgame workhorse.

## Level 5 — Spawner+mixable shapes (the game breaks open)

- A spawner slot produces copies of the slotted shape minus the
  spawner attribute, so a **spawner+mixable shape spawns mixable
  shapes** (shipped 2026-12-30 — consistent behaviour, and it gives
  the endgame a destination).
- The first one comes from forging a mixable hexagon, which
  embodies 120 mixable circles. Mass mixable production is
  cheapest from three 8-sided slots (12.6 h focused to build,
  then a mixable every 72 seconds), so 120 mixables take 2.4 h
  and the first spawner+mixable circle lands ~20 h cumulative.
- Once slotted it spawns a mixable circle every 9 seconds on
  average, so it bootstraps: second mixable hexagon in 18 min, a
  secondary spawner hexagon's worth of mixables (240) in 36 min,
  the whole rainbow forge (720) in under 2 h. Rainbow lands
  ~22 h cumulative.
- The longest remaining stretch is secondary circle (~9 h) to
  spawner+mixable (~20 h) — building the 8-sided slots — which is
  exactly the stretch the hungry shape's menus fill with recurring
  decisions and 2x bursts.

## The challenge to tackle next

Levels 1-5 each end with an unlock that changes how the game is
played, and since wrap-at-10 the gaps between unlocks are a few
hours each instead of a wall. The new question is what comes
*after* the rainbow (~22 h lower bound): the white shape and
possible black/bronze/silver/gold endgame in TODO.md stop being
theoretical and become the actual next content. What remains is
to measure the hungry shape in real play — menu budget, ratio,
cooldowns, feeder resets — now that mixable cravings are
affordable in menus much earlier.

## Times to each level (2026-12-30 calculations + simulations)

Assumptions: spawner-hexagon slots and a bot pipeline (hexagon bots
feeding the forge, circle bots sorting) produce one spawner circle
per tick focused on one colour, or one per colour every 9 seconds
balanced across the three primaries. A spawner shape with s sides
embodies (s-1)! spawner circles. Cumulative times include the
levels before, roughly.

| Milestone | Focused | Balanced | Cumulative (best route) |
|---|---|---|---|
| First hexagon | — | — | ~18 min |
| First spawner hexagon | ~2.6 h rush | ~2 h | ~2 h |
| Three primary edges / first bot | — | ~3 h | ~3 h |
| Bot fleet of 8 | — | +2.1 h (each extra bot ~18 min of production) | ~5 h |
| 7-sided spawners | +0.6 h | +1.8 h (all colours) | ~6–7 h |
| 8-sided spawners | +4.2 h | +12.6 h (all colours) | ~10–18 h |
| 9-sided spawner | +33.6 h | +100.8 h | not needed (9 is max) |
| First mixable circle | see below | see below | ~6-7 h |
| First secondary circle | see below | see below | ~8-9 h |
| First spawner+mixable circle | see below | — | ~20 h |
| First secondary spawner hexagon | via level 5 bootstrap | — | ~21 h |
| Rainbow forge (all 6 edges) | via level 5 bootstrap | — | ~22 h |

Notes on the routes:

- **Each spawner level costs sidesx the previous one.** From the
  fleet, 7-sided is under an hour focused, 8-sided about 4 hours,
  9-sided 34 — but at wrap-10 nothing needs a 9-sided spawner.
- **Mixable is cheap now.** Three hexagon slots spawn 3,024
  hexagons in ~50 min; three 7-sided slots spawn 504 heptagons in
  8 min; three 8-sided slots spawn 72 octagons in 72 s. The
  bottleneck moved from spawning to building the slots.
- **Secondary circle** needs a red and a yellow mixable: repeat
  the route per colour, ~1-2 h marginal each after the fleet.
- **Spawner+mixable** needs a mixable hexagon: 120 mixables.
  Three 8-sided slots (12.6 h focused to build after the fleet)
  make one every 72 s, so 2.4 h of spawning; ~20 h cumulative.
  The bootstrap then finishes the rainbow in under 2 h.
- **Simulated pipeline rates hold up with hourly tidying.**
  Martin's 6-bot balanced setup, simulated headlessly for 33.6
  game-hours with a tidy every hour (trash plain heptagons, pull
  intermediates together): ~12,800 embodied circles gained per
  colour vs 13,440 theoretical (95%), cap reached only 2.2% of
  ticks, 8-sided spawners in every colour by ~12.5 h. Focused
  single-colour version: 40,329 embodied circles in 33.6 h,
  essentially 100% of theoretical, one merge short of a 9-sided
  spawner (7 octagons banked). Unattended, the balanced setup
  still deadlocks at the cap after ~5 h, as found 2026-12-29.

