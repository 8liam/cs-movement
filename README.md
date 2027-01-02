# @unsurf/cs-movement

Counter-Strike / Source-engine movement physics as a standalone TypeScript library.

Bhop, surf, air-strafing, ladders, swimming, ducking, stamina, and plane-based brush collision.
Renderer-agnostic. Zero runtime dependencies. Runs headless in Node.

```bash
npm i @unsurf/cs-movement
```

## Quick start

### Browser

```ts
import { World, PlayerController, brushFromAABB, vec3, DEFAULT_SETTINGS } from '@unsurf/cs-movement';

const world = new World();
world.solids.push(brushFromAABB(vec3(-512, -16, -512), vec3(512, 0, 512)));

const player = new PlayerController(world, structuredClone(DEFAULT_SETTINGS), vec3(0, 8, 0));
player.bindInput(canvas);

function gameLoop(dt: number) {
  player.tick(dt);
  // read player.origin, player.velocity, player.onGround, etc.
}
```

### Headless (Node / server)

```ts
import { World, PlayerController, brushFromAABB, vec3, DEFAULT_SETTINGS } from '@unsurf/cs-movement';

const world = new World();
world.solids.push(brushFromAABB(vec3(-8192, -64, -8192), vec3(8192, 0, 8192)));

const player = new PlayerController(world, structuredClone(DEFAULT_SETTINGS), vec3(0, 5, 0));
player.input.forward = true;
for (let i = 0; i < 512; i++) player.tick(1 / 128);

console.log(player.horizontalSpeed); // ~250
```

## How it works

The simulation is a single `tick(dt)` call that runs the full Source engine pipeline: duck, ladder, water check, jump, ground/air/swim movement, collision, landing. It mutates the player's own fields, with no allocation per tick.

**What you bring:** geometry (brushes), a render loop, and input.
**What this provides:** the physics. Read `player.origin` and `player.velocity` each frame to draw.

### Replays

The same settings, world, start, `dt` and inputs give the same run, bit for bit, in every JavaScript engine. `Math.sin`, `Math.cos` and `Math.exp` can differ in their last digits from one browser to the next, so the physics has its own. To record a run, keep `input`, `yaw` and `pitch` for each tick. Code of your own that places brushes or changes the player should use the exported `sin`, `cos` and `exp` too. A recording only plays back on the version of the library that made it.

### Building a world

```ts
import { World, brushFromAABB, brushFromOrientedBox } from '@unsurf/cs-movement';

const world = new World();

// Flat floor
world.solids.push(brushFromAABB(vec3(-512, -16, -512), vec3(512, 0, 512)));

// Surf ramp — tilt the "up" axis away from vertical
const ramp = brushFromOrientedBox(
  vec3(0, 100, 0),        // center
  vec3(200, 8, 200),      // half-extents
  vec3(1, 0, 0),          // local X
  vec3(0, 0.7, 0.7),      // local Y (tilted = surfable)
  vec3(0, -0.7, 0.7),     // local Z
);
world.solids.push(ramp);

// Ladder: a solid brush. Any side face can be climbed.
world.ladders.push(brushFromAABB(vec3(96, 0, -24), vec3(100, 600, 24)));

// Water: a volume, never solid. Its top face is the surface.
world.water.push(brushFromAABB(vec3(-256, 0, -256), vec3(256, 96, 256)));
```

### Ladders

Ladder brushes go in `world.ladders`. They are solid, like `CONTENTS_LADDER` brushes in a CS:GO map, and any convex brush works. This is a port of `CGameMovement::LadderMove` and `CCSGameMovement::OnLadder`.

- A player who holds a movement key grabs a ladder when a hull trace of 2 units along the move direction hits one. The face that was hit gives the climb direction (`player.ladderNormal`). The top face of a brush is never climbable.
- A climber stays on while a trace of 10 units into that face still hits the ladder. There is no regrip delay.
- Each key adds 200 u/s before the `ladderScaleSpeed` scale (0.78 by default), so forward climbs at 156 u/s and forward plus strafe at a diagonal is the fastclimb. Walk or duck climbs at 0.34 of that.
- Jump pushes off at 270 u/s along the face normal. It is ignored for 0.2 seconds after a grab, except that a climber with ground under the feet does a normal jump in that time. The cliff-edge catch below starts no such wait.
- A player who walks off a ledge (not after a jump), holds a movement key, falls slower than 50 u/s and has both horizontal velocity components non-zero is put on a ladder found within 24 units behind them, 6 units down. This is CS:GO's cliff-edge catch.

Since 0.6.0 a ladder is a brush, not a volume with a `facing` vector. A padded trigger-style volume from an older map has to become the thin solid brush at the rungs, or the player will stand in front of an invisible wall.

### Trace rules

`world.trace` and `traceBox` are a port of the CS:GO engine trace for hull sweeps (`CM_BoxTrace` and what it calls in `engine/cmodel.cpp`):

- A sweep hits a face only if its end reaches or passes it. A move that ends short of a face is not a hit, however close.
- A hit stops 0.03125 (`DIST_EPSILON`) short of the face.
- A hull that starts touching or inside a brush is `startSolid`. If it never gets out, `allSolid` is set and `fraction` is 0.
- A trace whose start and end are equal is a position test. Touching counts as solid.
- `contents` holds the contents bits of the brush that was hit (`CONTENTS_SOLID`, plus `CONTENTS_LADDER` for a ladder).

A brush with six axis-aligned sides takes the engine's box path, any other brush its general path. Give a general brush its axis-aligned bevel planes, as `brushFromOrientedBox` does and as a map compiler does.

A hull of zero size is a ray. A ray that starts in a brush and reaches the next one before it is out of the first is still in solid there: the second brush is not a hit. A hull in the same place is stopped by it.

### Not ported: the ledge mantle helper

CS:GO has `sv_ledge_mantle_helper` (default 1), meant to carry a player who jumps at a window holding forward and duck onto the sill. It is left out because in the March 2019 source it can never start. The code only accepts a ledge within 12 units of the point 16 units under the feet, but it looks for the ledge at twice the distance to the wall plus 1.5 units, and a wall cannot be nearer than 5.97 units to the 20 unit feet hull of a player whose own 32 unit hull is clear. That puts the ledge at least 13.4 units away. Valve's code, run tick by tick next to this library through 1.4 million ticks of jumps at windows, vents and ledges in all three modes, never started one.

### Water

Water volumes go in `world.water`. They do not collide with anything. They only decide where the player swims, the way `CONTENTS_WATER` brushes do in Source. This is CS:GO's default water (`sv_water_swim_mode 0`), ported from `CGameMovement::CheckWater`, `WaterMove`, `CheckWaterJump` and `WaterJump`.

Three points up the middle of the hull are tested each tick: 1 unit above the feet, the hull's mid height (36 standing, 27 ducked) and the eyes (64 standing, 46 ducked). `player.waterLevel` is how many of them are wet, 0 to 3. A point exactly on a volume's top face is dry, as in Source, so a player standing in water 36 units deep wades and in 37 units swims.

| `waterLevel` | Movement |
| --- | --- |
| `0`, `1` (feet) | Normal walking and jumping at full speed |
| `2` (waist), `3` (eyes) | Swimming: no gravity, 3D movement along the view, top speed 80% of max speed (200 of 250) |

While swimming:

- No input sinks the player at 48 u/s.
- Holding jump sets vertical speed to 100 u/s every tick. At the surface this is the bob: the player rises until the waist leaves the water, gravity takes over for about 7 units, and the cycle repeats. Jump never launches a real jump from waist-deep water.
- Swimming forward while looking up adds lift (`forwardmove * forward.z * 2`, capped at 260), so looking up 30 degrees climbs at 60.
- Friction and acceleration act on the whole 3D velocity, so strafing gains nothing under water.
- Landing on the bottom costs no stamina.
- Ducking while at least waist-deep does not shift the feet up. Standing back up still drops them 9 units, as in CS:GO.

Exactly waist-deep and facing a ledge within 24 units whose top is under the point 8 units above the eyes, the player hops out: 256 u/s up, then up to 2 seconds held against the wall at 50 u/s with no air control. `player.waterJumpTime` is the time left in milliseconds.

Source samples each of the three points at most once per tick unless it has moved more than a unit since. That is ported too, so `waterLevel` after a slow tick can be the level from where the tick started.

Not ported: Danger Zone's surface float (`sv_water_swim_mode 1`), slime, `+moveup`/`+movedown`, swim sounds and splashes.

### Player fields

| Field | What it is |
| --- | --- |
| `origin`, `velocity` | Position and velocity (Source units/sec) |
| `yaw`, `pitch` | View angles in degrees |
| `onGround`, `groundNormal` | Grounded state + surface normal |
| `ducked`, `ducking`, `duckFrac` | `ducked` = ducked hull is active; `ducking` = duck/unduck transition in progress; `duckFrac` = CS's `m_flDuckAmount`, 0→1 (drives eye height and the speed crop) |
| `surfing` | True on steep-but-surfable slopes |
| `onLadder`, `ladderNormal` | On a ladder, and the normal of the face being climbed. A climber resting at the foot of a ladder has `onGround` true as well, as in CS:GO |
| `waterLevel` | `0` dry, `1` feet, `2` waist (swimming from here), `3` eyes. Compare with `WATER_LEVEL` |
| `waterJumpTime` | Milliseconds left of a hop out of the water onto a ledge, `0` otherwise |
| `horizontalSpeed` | `length2D(velocity)` — the HUD number |
| `eyeHeight` | Eye height for the current duck amount (eased like CS's `SetDuckedEyeOffset`): 64.062561 standing, 46.044968 ducked, the values a CS:GO client gets from the server's 64 and 46 |
| `maxSpeed` | Max speed for the current tick (CS's `mv->m_flMaxSpeed`): `runSpeed` with the KZTimer or SimpleKZ boost, cut by the walk key, stamina and the duck amount |
| `stamina` | Fatigue pool in CS units, 0–`settings.stamina.max` (only when `settings.stamina.enabled`) |
| `lastHopQuality` | `'perfect'` / `'normal'` / `null` (only when `settings.perf.enabled`) |

### Input

`bindInput(element)` wires WASD/Space/Shift/Ctrl/C/R + pointer-lock mouse + mousewheel bhop. Or drive `player.input` directly:

```ts
player.input.forward = true;
player.input.jump = true;
player.tick(1 / 128);
```

## Settings

Every tunable lives on one `Settings` object, mutated live and read each tick.

```ts
import { DEFAULT_SETTINGS } from '@unsurf/cs-movement';

const settings = structuredClone(DEFAULT_SETTINGS);
settings.autobhop = true;
settings.bhopSpeedClamp = false; // uncapped CS:GO-style bhop
settings.airAccelerate = 100;   // KZ server default (CS:GO is 12)
```

| Setting | Default | What it does |
| --- | --- | --- |
| `autobhop` | `true` | Holding jump re-hops every grounded tick |
| `bhopSpeedClamp` | `true` | Clamps takeoff to 286 u/s: 1.1 x 260, the player max speed CS:GO uses for every weapon (not `runSpeed`, and not the duck/walk-cropped speed) |
| `noPrestrafe` | `true` | Ground speed ceiling prevents prestrafe carry |
| `airAccelerate` | `100` | `sv_airaccelerate` — CS:GO default is `12` |
| `runSpeed` / `walkSpeed` / `crouchSpeed` | `250` / `130` / `85` | Max speeds in units/sec |
| `ladderScaleSpeed` | `0.78` | `sv_ladder_scale_speed`: scale on the climb velocity. `0.78` climbs straight up at 156 u/s, `1` (KZTimer servers) at 200. As in the engine, more than `1` counts as `1`, and `0` turns the scale off (200 u/s). Optional: absent means `0.78` |
| `friction` / `accelerate` | `5.2` / `5.5` | `sv_friction` and `sv_accelerate`, on the ground and in water. Optional |
| `maxJumpSpeed` | none | Cap on the horizontal speed of a jump. Optional |
| `kztPrestrafe` | off | KZTimer's prestrafe, see below. Optional |
| `game` | `'csgo'` | Whose player it is. `'css'` is Counter-Strike: Source, see below. Optional |
| `simpleKz` | off | SimpleKZ's prestrafe and takeoff speed, see below. Optional |
| `sensitivity` | `1.5` | Mouse sensitivity |
| `mYaw` | `0.022` | Degrees per mouse count |
| `viewPunch` | `false` | Landing view-punch offset |
| `stamina` | disabled | CS:GO's stamina (`sv_stamina*`: max 80, jump 0.08/land 0.05 per u/s, recovery 60/s) |
| `perf` | disabled | Perfect-bhop velocity carry |

### KZTimer

`KZT_SETTINGS` is a preset that plays like KZTimer, the CS:GO KZ mode:

```ts
import { KZT_SETTINGS } from '@unsurf/cs-movement';

const settings = structuredClone(KZT_SETTINGS);
settings.autobhop = true; // KZTimer has none
```

| Setting | In the preset | What it does |
| --- | --- | --- |
| `kztPrestrafe` | `true` | Turning with a strafe key while running raises the ground speed from 250 to about 276 in half a second. W, A and D together work too and run straight (the "ourfather"). It stays for 0.2 seconds after the last turn, and a turn of more than about 0.6 seconds loses it again |
| `maxJumpSpeed` | `380` | The most horizontal speed a jump leaves the ground with |
| `friction` / `accelerate` | `5` / `6.5` | `sv_friction` and `sv_accelerate`. CS:GO has 5.2 and 5.5 |
| `ladderScaleSpeed` | `1` | Climbs at 200 u/s |
| `autobhop`, `bhopSpeedClamp` | `false` | Every hop needs a fresh press, and nothing clamps it to 286 |

The first four rows are optional settings and work without the preset. The numbers come from the KZTimer and GOKZ plugins, the code does not. KZTimer only runs at 128 ticks, and so should this preset. After a teleport of your own, call `resetKztPrestrafe(player.kztPrestrafe, player.yaw)`. Not in it: KZTimer's 315 cap on a jump out of a double duck, its slope fix, and GOKZ's rule that a jump and duck on the same tick jumps standing.

GOKZ's KZTimer mode is this preset too. Its two other modes have their own.

### SimpleKZ and Vanilla

`SKZ_SETTINGS` plays like GOKZ's SimpleKZ mode, and `VANILLA_SETTINGS` like its Vanilla mode. Both are for 128 ticks and have no auto bhop.

| Setting | SimpleKZ | Vanilla |
| --- | --- | --- |
| `simpleKz` | `true` | off |
| `friction` / `accelerate` | `5.2` / `6.5` | `5.2` / `5.5` |
| `airAccelerate` | `100` | `12` |
| `ladderScaleSpeed` | `1` | `0.78` |
| `stamina` | off | on |
| `bhopSpeedClamp` | `false` | `true` |

`simpleKz` does two things:

- Turning while running adds up to 26.5 u/s, so 250 becomes 276.5 after 0.6 seconds at 90 degrees a second. A slower turn adds less. Any one movement key is enough. It stays while the turn goes on, shrinks when the turn slows down, and starts again when the turn changes direction.
- A perfect hop takes off with 0.2 times the landing speed and 200, times the prestrafe at the landing, and never faster than the landing. A landing at 300 leaves with 260. A press up to 3 ticks early still counts. The prestrafe fades in the air by 36 u/s a second.

The numbers come from the GOKZ plugins, the code does not. After a teleport of your own, call `resetSimpleKz(player.simpleKz, player.yaw)`. Not in it: SimpleKZ's slope fix, its faster duck and its even jump height, and the rule that a jump and duck on the same tick jumps standing, which all GOKZ modes have.

### Counter-Strike: Source

`game: 'css'` gives the player the body of Counter-Strike: Source, its duck and its ground acceleration:

```ts
const settings = structuredClone(DEFAULT_SETTINGS);
settings.game = 'css';
settings.noPrestrafe = false; // only CS:GO caps the speed on the ground
```

| | CS:GO | CS:S |
| --- | --- | --- |
| Hull, standing and ducked | 72 and 54 | 62 and 45 |
| Eyes, standing and ducked | 64 and 46 | 64 and 47 |
| Feet in the air, ducking and standing up | 9 | 8.5 |
| Duck on the ground | 0.16 seconds, slower when the key is pressed often | 0.4 seconds down, 0.2 seconds up |
| Speed while ducking | eases with the duck | full speed until ducked, then `crouchSpeed` until standing |
| Jump while standing up | yes | no |

Use `bodyOf(settings)` for the sizes. Choose the game before you make the player, or call `respawn()` after a change. It changes nothing else, so set `friction`, `accelerate` and the rest for the server you have in mind. At Source's 66 ticks `dt` is exactly 0.015.

The hull heights come from Valve's [Dimensions page](https://developer.valvesoftware.com/wiki/Dimensions_(Half-Life_2_and_Counter-Strike:_Source)), and a test reaches the jump heights in its table. The duck and the acceleration are ported from the public Source SDK 2013, which CS:S may differ from in details. The ducked eyes (47) are unproven. Not in it: the stamina of CS:S. `stamina` is the one of CS:GO. Ladders and water are also those of CS:GO.

### Bunnyhopping modes

| `autobhop` | `bhopSpeedClamp` | Behavior |
| --- | --- | --- |
| `true` | `true` | KZ/HNS — auto-rehop, speed capped |
| `true` | `false` | Uncapped — speed compounds without bound |
| `false` | either | Vanilla — jump only fires on fresh press |

## API reference

Everything is exported from `@unsurf/cs-movement`.

### Player

- `PlayerController` — the main class. Constructor: `(world, settings, spawn, opts?)`
- `PlayerOptions` — `{ log?: (msg: string) => void }`
- Methods: `tick(dt)`, `respawn()`, `bindInput(el)`, `tickHistoryText()`
- Properties: `origin`, `velocity`, `yaw`, `pitch`, `onGround`, `ducked`, `surfing`, `onLadder`, `ladderNormal`, `waterLevel`, `waterJumpTime`, `input`, `stamina`, `maxSpeed`, `lastHopQuality`, `horizontalSpeed`, `eyeHeight`, `mins`, `maxs`, `prevPos`/`currPos`, `prevEye`/`currEye`, `landingVelocity`, `landPunch`

### World & Collision

- `World`: `{ solids: Brush[], ladders: Brush[], water: Brush[] }`
- `world.trace(start, end, mins, maxs, out?)`: hull sweep through solids and ladders
- `world.isPositionFree(origin, mins, maxs)`: position test
- `world.pointContents(point)`: contents bits at a point (`CONTENTS_SOLID` alone inside a solid, else `CONTENTS_WATER` and `CONTENTS_LADDER` bits)
- `world.isPointInWater(point)`: is the point inside any water volume
- `brushFromAABB(min, max)` — axis-aligned box
- `brushFromOrientedBox(center, halfExtents, ax, ay, az)` — oriented box
- `traceBox(start, end, mins, maxs, brushes, out?)`: hull sweep through a brush list
- `beginTrace`, `clipTraceToBrushes`, `clipTraceToCandidates`, `endTrace`: the same sweep in steps, for brush lists with different contents or a broadphase of your own
- `boxInBrush(origin, mins, maxs, brush)` — containment test
- `pointInBrush(point, brush)`: point containment as Source's point contents sees it. Faces count as inside, except a face that points straight up
- Types: `Brush`, `Plane`, `TraceResult`, `WaterLevel`

### Settings

- `Settings`, `CrosshairSettings`, `StaminaSettings`, `PerfSettings` — types
- `DEFAULT_SETTINGS` — default values
- `KZT_SETTINGS`: the KZTimer preset
- `SKZ_SETTINGS`, `VANILLA_SETTINGS`: GOKZ's SimpleKZ and Vanilla modes
- `bodyOf(settings)`: the sizes of the player, `CSGO_BODY` or `CSS_BODY`. Type: `PlayerBody`
- `loadSettings()` / `saveSettings()` — localStorage persistence (browser only)

### Math

- `Vec3` type, `vec3(x, y, z)` constructor
- `copy`, `set`, `add`, `sub`, `addScaled`, `scale`, `dot`, `cross`, `length`, `length2D`, `lengthSq`, `normalize`, `clone`
- `sin`, `cos`, `exp`: the same result in every JavaScript engine

### Physics (pure functions)

- `applyFriction`, `accelerate`, `airAccelerate`, `clipVelocity`
- `addStamina`, `recoverStamina`, `staminaJumpMultiplier`, `staminaSpeedMultiplier`
- `applyAirSpeedCeiling`

### Constants

`GRAVITY`, `RUN_SPEED`, `WALK_SPEED`, `CROUCH_SPEED`, `PLAYER_MAX_SPEED`, `STANDABLE_NORMAL`, `JUMP_HEIGHT`, `JUMP_VELOCITY`, `HULL_HALF_WIDTH`, `HULL_STAND_HEIGHT`, `HULL_DUCK_HEIGHT`, `EYE_STAND`, `EYE_DUCK`, `LADDER_SPEED`, `LADDER_DISTANCE`, `CONTENTS_SOLID`, `CONTENTS_WATER`, `CONTENTS_LADDER`, `DIST_EPSILON`, `STEP_HEIGHT`, `M_YAW`, `PITCH_CLAMP`, `WATER_LEVEL`, `SWIM_JUMP_VELOCITY`, `WATER_SINK_SPEED`, `WATER_MOVE_SPEED_MULTIPLIER`, `WATERJUMP_HEIGHT`, plus per-module tunables.

## License

Parts of this library are ported from Valve's CS:GO source code, which Valve has not released under an open licence. Apache-2.0 covers only the original work, not the ported parts, and no licence to those is granted here. [NOTICE](./NOTICE) lists them.

Original work: Copyright 2026 unsurf, [Apache-2.0](./LICENSE). If you redistribute it, ship `LICENSE` and `NOTICE`, keep the `@license` headers, and mark modified files.
