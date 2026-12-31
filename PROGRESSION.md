# Shapes progression

How the game currently unfolds, level by level: what the player is
doing, what unlocks, and where the loop stops being interesting.
Written 2026-12-30, after bots and the hungry shape shipped to
main. Times are rough lower bounds from the spawn maths (perfect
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

## Level 4 — Nine-sided spawners (the current wall)

- **The next logical step:** point the bot workflow at building a
  pipeline that produces 9-sided spawner shapes, then retune it to
  merge 9-sided shapes up towards a mixable.
- **Why it's dull:** apart from the hungry shape's recurring
  menus, nothing new unlocks on the way. A 9-sided
  spawner shape embodies 40,320 spawner circles of one colour, each
  one starting as a plain hexagon through the forge. A balanced
  6-bot setup (spawner hexagons in the slots, three bots feeding
  the forge, three sorting circles) produces one spawner circle
  per colour every 9 seconds — about **101 hours** of running to
  a 9-sided spawner, or ~34 hours focused on a single colour.
  Bots removed the forge-interaction friction, but the wait itself
  is the wall now: no new decisions, no new mechanics, just
  throughput and the occasional manual tidy. The journey to the
  next level is uninteresting even though the destination is good.

## Level 5 — Mixable shapes and secondary colours

- **Mixable:** merging eleven 11-sided shapes wraps to a mixable
  circle. Two mixable circles two steps apart on the colour wheel
  mix into a plain circle of the colour between them — the first
  secondary colour. The cheap route is 8-sided slots, not 9-sided
  spawners (see times below): first mixable ~24 h cumulative,
  first secondary circle ~43 h.
- **The problem repeats, worse:** a secondary colour is a dead end
  until it has spawner shapes, and a secondary spawner hexagon
  needs 120 secondary circles — 240 mixable primaries — before it
  exists. Mass-producing those directly is ~300 h after the fleet.
  The way through is level 6.

## Level 6 — Spawner+mixable shapes (the game breaks open)

- A spawner slot produces copies of the slotted shape minus the
  spawner attribute, so a **spawner+mixable shape spawns mixable
  shapes** (shipped 2026-12-30 — consistent behaviour, and it gives
  the endgame a destination).
- The first one is deep: it comes from forging a mixable hexagon,
  which embodies 120 mixable circles. Mass mixable production is
  cheapest from 9-sided slots (~101 h to build three, then a
  mixable every ~50 min), so the first spawner+mixable circle
  lands ~200 h after the bot fleet, ~205 h cumulative.
- Once slotted it spawns a mixable circle every 9 seconds on
  average, so it bootstraps: second mixable hexagon in 18 min, a
  secondary spawner hexagon's worth of mixables (240) in 36 min,
  the whole rainbow forge (720) in under 2 h. Rainbow lands
  ~210 h cumulative instead of ~700 h, and the optimal path skips
  mass secondary production entirely.
- It does not shorten the dull stretch (fleet 5 h, mixable 24 h,
  secondary circle 43 h, then ~160 h to the mixable hexagon), but
  it gives that stretch a destination with a spectacular payoff —
  the first spawner+mixable shape as the moment the game breaks
  open, like the first bot.

## The challenge to tackle next

Levels 1–3 each end with an unlock that changes how the game is
played, and the time between unlocks is filled with a loop that is
itself getting faster or more interesting. Level 4 breaks the
pattern: the gap between the bot fleet and the first 9-sided
spawner (and on to mixable) is one long stretch of throughput.

The hungry shape (shipped 2026-12-30) is the first answer: it
puts recurring decisions and a burst accelerator along that
stretch without shortening the underlying road. What remains is
to measure and tune it in real play — menu budget, ratio,
cooldowns, feeder resets — and decide whether the stretch also
needs another unlock or formula. See the forge-wall, formula and
storage items in TODO.md.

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
| 9-sided spawner | +33.6 h | +100.8 h | ~39 h focused |
| 10-sided spawner | +302 h | +907 h | — |
| First mixable circle | see below | see below | ~24 h |
| First secondary circle | see below | see below | ~43 h |
| First spawner+mixable circle | ~200 h after fleet | — | ~205 h |
| First secondary spawner hexagon | via level 6 bootstrap | — | ~206 h |
| Rainbow forge (all 6 edges) | via level 6 bootstrap | — | ~210 h |

Notes on the routes:

- **Each spawner level costs sides× the previous one.** From the
  fleet, 7-sided is under an hour focused, 8-sided about 4 hours,
  9-sided 34, 10-sided 302. The wall is not one step, it is the
  multiplier.
- **Mixable does not need 9-sided spawners.** The cheap route is
  8-sided slots: build three red 8-sided spawner slots with the
  focused pipeline (12.6 h), then let them spawn plain octagons
  and merge those up (7,920 octagons, 6.6 h) into a mixable
  circle. Building 9-sided slots first is slower (33.6 h build,
  0.8 h save). Simulated: three red octagon slots with bots
  fetching octagons/nonagons/decagons/hendecagons to piles formed
  a mixable circle at ~6.6 h, board peaking at 37 shapes.
- **But three colours in parallel clog structurally.** Saving for
  mixable in all three primaries at once needs up to ~34
  intermediates per colour (7 octagons + 8 nonagons + 9 decagons +
  10 hendecagons), 102 total against a 64 cap. Simulated with
  balanced octagon slots, the board hit the cap and stayed there
  (91% of ticks), reaching only ~9% of a mixable per colour in
  19.8 h. Mixable saving is a one-colour-at-a-time activity.
- **Secondary circle** needs a red and a yellow mixable: repeat
  the octagon route per colour, ~19 h each after the fleet, so
  ~43 h cumulative. A secondary colour you can actually use needs
  its spawner hexagon: 120 secondary circles = 240 mixables.
  Mass-producing those directly is ~300 h after the fleet (9-sided
  slots, a mixable every ~50 min), and rainbow ~695 h — but since
  2026-12-30 the route goes through level 6 instead: 120 mixables
  for a mixable hexagon (~200 h after the fleet), forge it into a
  spawner+mixable circle, and the bootstrap finishes the endgame
  in hours.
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

