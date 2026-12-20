# Aurora Relay — light the ice runway

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/Yalo-z/aurora-relay-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/Yalo-z/aurora-relay-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Polar night over the ice cap, aurora overhead, and a ski plane — RIME-04,
twin booms, orange beacon pods under the wing — racing a blizzard to light
ice runway RWY 36. Brush weather sounders to arm the pods, thread electric
ion gates to sync them, skim the ice to charge, then ignition-drop the
whole salvo in a fan of light pillars down the strip. Every synced pod
raises the multiplier, so greed pays — if a blizzard wall doesn't knock
them loose first.

## How to play

- **Bank / climb**: arrow keys or A/D + W/S. The mouse steers too.
- **SHIFT** boost, **SPACE** (or click) ignition-drops every armed pod
  along the amber preview arc onto the runway drop zone.
- Thread an **ion gate** for +150, a charge boost and a free synced pod.
  Skim below 60 ft or ride a glowing **katabatic wind** band to charge.
- **Blizzard walls** knock two pods loose. Six racks under the wing.
- When the 90-second clock runs out you grease her onto **RWY 36 ICE**
  (PAPI lights and all) and get your stamped flight log.
- **R** restart, **M** mute. Synthesized WebAudio, a screen-reader
  status line, zero assets, zero network: open `game/index.html` in a
  desktop browser and fly. `?shot=play|title|flare|approach|skim&seed=7`
  shows deterministic showcase states of the real game.

## Design notes

The whole scene is one canvas painter: three aurora curtains with ray
striations over a star field and moon, blue-shadowed snow peaks, an ice
cap with sastrugi, pressure-ridge cracks and aurora reflections, snow
ridges with lit research stations and route beacons, then the aircraft
itself — white-and-orange twin-boom ski plane, searchlight cones raking
the ice, lit instruments glowing through the canopy, six beacon pods
that light up as they arm. Instruments are flown, not decorative:
heading tape, speed and altitude tapes, attitude ball, compass card and
pod-sync gauge all read the same flight state the physics integrates,
and the amber arc previews where the salvo will plant. Screenshots are
deterministic states of the real game, rendered by its own drawing code.

MIT licensed; see `LICENSE`.
