// Headless integration tests: run the full PlayerController pipeline against
// a tiny brush world and assert emergent CS:GO behaviors (landing, ground
// speed cap, autobhop air-strafe gain, the vanilla no-pogo rule), plus the
// ramp-base regression that doesn't map to a single behavior folder.

import { describe, expect, it } from 'vitest';
import { set, vec3 } from '../math/vec3';
import { World } from '../physics/World/World';
import { brushFromAABB, brushFromOrientedBox } from '../physics/Collision/Collision';
import { PlayerController } from './PlayerController';
import { WATER_LEVEL } from './CheckWater/CheckWater.config';
import { EYE_DUCK, EYE_STAND } from './Duck/Duck.config';
import { DEFAULT_SETTINGS } from '../settings/Settings';
import type { Settings } from '../settings/Settings';

const DT = 1 / 128;

function makeWorld(): World {
  const world = new World();
  world.solids.push(brushFromAABB(vec3(-8192, -64, -8192), vec3(8192, 0, 8192)));
  return world;
}

function makeSettings(overrides: Partial<Settings> = {}): Settings {
  return { ...structuredClone(DEFAULT_SETTINGS), ...overrides };
}

function run(player: PlayerController, ticks: number, perTick?: () => void): void {
  for (let i = 0; i < ticks; i++) {
    perTick?.();
    player.tick(DT);
  }
}

describe('PlayerController', () => {
  it('falls, lands, and comes to rest on the floor', () => {
    const player = new PlayerController(makeWorld(), makeSettings(), vec3(0, 100, 0));
    run(player, 256);
    expect(player.onGround).toBe(true);
    expect(player.origin.y).toBeLessThan(0.1);
    expect(player.horizontalSpeed).toBe(0);
  });

  it('caps ground speed at runSpeed', () => {
    const player = new PlayerController(makeWorld(), makeSettings(), vec3(0, 5, 0));
    player.input.forward = true;
    run(player, 512); // 4 seconds
    expect(player.horizontalSpeed).toBeGreaterThan(245);
    expect(player.horizontalSpeed).toBeLessThanOrEqual(250.001);
  });

  it('walk and crouch use their flat speed values', () => {
    const walker = new PlayerController(makeWorld(), makeSettings(), vec3(0, 5, 0));
    walker.input.forward = true;
    walker.input.walk = true;
    run(walker, 512);
    expect(walker.horizontalSpeed).toBeCloseTo(130, 0);

    const croucher = new PlayerController(makeWorld(), makeSettings(), vec3(0, 5, 0));
    croucher.input.forward = true;
    croucher.input.duck = true;
    run(croucher, 512);
    expect(croucher.ducked).toBe(true);
    expect(croucher.horizontalSpeed).toBeCloseTo(85, 0);
  });

  it('bhop speed clamp holds autobhop cruising speed near 1.1 × maxspeed', () => {
    // noPrestrafe is exercised separately (AirMove.test.ts); disabled here so
    // this test isolates bhopSpeedClamp's own takeoff-clamp + air-strafe
    // interaction, same as before that setting existed.
    const player = new PlayerController(makeWorld(), makeSettings({ noPrestrafe: false }), vec3(0, 5, 0));
    player.input.forward = true;
    run(player, 128);
    player.input.forward = false;
    player.input.right = true;
    player.input.jump = true;
    let peak = 0;
    run(player, 1024, () => {
      player.yaw -= 0.8; // steady air-strafe turn
      peak = Math.max(peak, player.horizontalSpeed);
    });
    // Takeoffs clamp to 286; only modest in-air gain on top of that is
    // possible before the next landing re-clamps.
    expect(peak).toBeGreaterThan(250);
    expect(peak).toBeLessThan(340);
  });

  it('gains speed without bound when the clamp is disabled', () => {
    const player = new PlayerController(
      makeWorld(),
      makeSettings({ bhopSpeedClamp: false, noPrestrafe: false }),
      vec3(0, 5, 0),
    );
    player.input.forward = true;
    run(player, 128);
    player.input.forward = false;
    player.input.right = true;
    player.input.jump = true;
    run(player, 512, () => {
      player.yaw -= 0.8;
    });
    expect(player.horizontalSpeed).toBeGreaterThan(300);
  });

  it('does not pogo when autobhop is off and jump is held', () => {
    const player = new PlayerController(makeWorld(), makeSettings({ autobhop: false }), vec3(0, 5, 0));
    run(player, 64); // settle on the ground
    player.input.jump = true;
    run(player, 128); // first press jumps...
    run(player, 256); // ...but by now we've landed again, still holding jump
    expect(player.onGround).toBe(true);
    expect(player.velocity.y).toBe(0);
  });

  it('jump reaches ~57 units above the floor', () => {
    const player = new PlayerController(makeWorld(), makeSettings(), vec3(0, 5, 0));
    run(player, 64);
    player.input.jump = true;
    let apex = 0;
    run(player, 200, () => {
      apex = Math.max(apex, player.origin.y);
    });
    expect(apex).toBeGreaterThan(55.5);
    expect(apex).toBeLessThan(58);
  });
});

// Ramp-base regression, from a live bug report: standing at (-1680, 10, -783)
// — the base of the west wall-ride — the player froze on the ramp's
// hull-expanded face with velocity climbing (the femto-fraction trace bug).
// With that fixed, the base must behave like authentic Source: at worst a
// brief ungrounded slide off the expanded face, resolving to rest on the
// floor — never a runaway.
describe('ramp base', () => {
  /** West wall-ride: ramp(-1663, 0, 270, 52, 2800, 300), sink 32 — no curb. */
  function westRingWorld(): World {
    const world = new World();
    world.solids.push(brushFromAABB(vec3(-2048, -64, -2048), vec3(2048, 0, 2048))); // ground
    world.solids.push(brushFromAABB(vec3(-2112, 0, -2048), vec3(-2048, 512, 2048))); // wall

    const tilt = (52 * Math.PI) / 180;
    const ax = vec3(0, 0, 1);
    const ay = vec3(Math.sin(tilt), Math.cos(tilt), 0);
    const az = vec3(-Math.cos(tilt), Math.sin(tilt), 0);
    const L = 300;
    const foot = vec3(-1663, -32, 0);
    const center = vec3(
      foot.x + az.x * (L / 2) - ay.x * 8,
      foot.y + az.y * (L / 2) - ay.y * 8,
      foot.z + az.z * (L / 2) - ay.z * 8,
    );
    world.solids.push(brushFromOrientedBox(center, vec3(1400, 8, L / 2), ax, ay, az));
    return world;
  }

  it('resolves the reported phantom-hover spot to grounded control', () => {
    const world = westRingWorld();
    const player = new PlayerController(world, structuredClone(DEFAULT_SETTINGS), vec3(-1680, 10, -783));

    let peak = 0;
    for (let i = 0; i < 512; i++) {
      player.tick(DT);
      peak = Math.max(peak, Math.hypot(player.velocity.x, player.velocity.y, player.velocity.z));
    }
    // No runaway: with no input, the player comes to rest on solid ground.
    expect(peak).toBeLessThan(300);
    expect(player.onGround).toBe(true);
    expect(player.horizontalSpeed).toBeLessThan(5);
    expect(world.isPositionFree(player.origin, player.mins, player.maxs)).toBe(true);
  });

  it('pressing into the base surfs the face with bounded speed, then settles', () => {
    const world = westRingWorld();
    const player = new PlayerController(world, structuredClone(DEFAULT_SETTINGS), vec3(-1600, 2, -783));
    player.yaw = 90; // face -x, toward the ramp
    player.input.forward = true;

    // Holding into a surf face pins you on it (that's how surfing works) —
    // the invariant is that speed stays bounded, never a runaway.
    for (let i = 0; i < 256; i++) {
      player.tick(DT);
      expect(Math.hypot(player.velocity.x, player.velocity.y, player.velocity.z)).toBeLessThan(500);
    }

    // Release: slide off, land, and come to rest under friction.
    player.input.forward = false;
    for (let i = 0; i < 384; i++) player.tick(DT);
    expect(player.onGround).toBe(true);
    expect(player.horizontalSpeed).toBeLessThan(100);
  });
});

// Water, through the whole tick (FullWalkMove's swim branch). Expected numbers
// are worked out by hand from the C++ at 64 tick: drag keeps 0.91875 of the
// speed per tick, swim acceleration adds 5.5 * 200 / 64 = 17.1875, and each
// half of gravity is 6.25.
describe('water', () => {
  const DT64 = 1 / 64;

  /** Open water below y = 0 with no bottom. */
  function deepWater(): World {
    const world = new World();
    world.water.push(brushFromAABB(vec3(-8192, -8192, -8192), vec3(8192, 0, 8192)));
    return world;
  }

  /** Floor at y = 0 with `depth` units of water on it. */
  function pool(depth: number): World {
    const world = makeWorld();
    world.water.push(brushFromAABB(vec3(-8192, 0, -8192), vec3(8192, depth, 8192)));
    return world;
  }

  function tick64(player: PlayerController, ticks: number): void {
    for (let i = 0; i < ticks; i++) player.tick(DT64);
  }

  it('water exactly waist high is waded, one unit more is swum', () => {
    // Standing on the floor the waist probe is 36 up, on the surface itself, which is dry.
    const wading = new PlayerController(pool(36), makeSettings(), vec3(0, 0, 0));
    tick64(wading, 8);
    expect(wading.onGround).toBe(true);
    expect(wading.waterLevel).toBe(WATER_LEVEL.Feet);

    const swimming = new PlayerController(pool(37), makeSettings(), vec3(0, 0, 0));
    tick64(swimming, 8);
    expect(swimming.waterLevel).toBe(WATER_LEVEL.Waist);
  });

  it('the walk key is judged on the speed the tick started with, not the speed after the jump push', () => {
    const player = new PlayerController(deepWater(), makeSettings(), vec3(0, -300, 0));
    player.velocity.y = -200; // too fast for the walk cap (130 + 25)
    player.input.walk = true;
    player.input.jump = true;
    player.input.forward = true;
    player.tick(DT64);
    // Run speed 250: wish (0, 260, -250), wish speed 200, so 17.1875 is added along the wish.
    // Had the cap been judged after the push to 100 up, it would be -130 / hypot(130, 260) * 8.9375.
    expect(player.velocity.z).toBeCloseTo((-250 / Math.hypot(250, 260)) * 17.1875, 10);
  });

  it('holding jump rises at about 100 u/s: 109.0625 on the first tick, 102.265625 after', () => {
    const player = new PlayerController(deepWater(), makeSettings(), vec3(0, -300, 0));
    player.input.jump = true;
    player.tick(DT64);
    // CheckJumpButton sets 100, drag takes it to 91.875, the swim adds 17.1875.
    expect(player.velocity.y).toBeCloseTo(109.0625, 10);
    expect(player.onGround).toBe(false);
    // Rising with nothing underfoot: surface friction 0.25 from here on.
    expect(player.surfaceFriction).toBe(0.25);
    for (let i = 0; i < 8; i++) {
      player.tick(DT64);
      expect(player.velocity.y).toBeCloseTo(102.265625, 10);
    }
  });

  it('the same at 128 tick: 104.53125, then 101.1328125', () => {
    const player = new PlayerController(deepWater(), makeSettings(), vec3(0, -300, 0));
    player.input.jump = true;
    player.tick(DT);
    expect(player.velocity.y).toBeCloseTo(104.53125, 10);
    player.tick(DT);
    expect(player.velocity.y).toBeCloseTo(101.1328125, 10);
  });

  it('holding jump bobs at the surface: waist near the waterline, eyes always out, never sinking', () => {
    const player = new PlayerController(deepWater(), makeSettings(), vec3(0, -300, 0));
    player.input.jump = true;
    tick64(player, 64 * 6); // swim up and settle into the bob
    let lowest = Infinity;
    let highest = -Infinity;
    let swimTicks = 0;
    let airTicks = 0;
    for (let i = 0; i < 64 * 6; i++) {
      player.tick(DT64);
      const waist = player.origin.y + 36;
      lowest = Math.min(lowest, waist);
      highest = Math.max(highest, waist);
      expect(player.origin.y + 64).toBeGreaterThan(0);
      if (player.waterLevel >= WATER_LEVEL.Waist) swimTicks++;
      else airTicks++;
    }
    // Pushed up at ~109 whenever the waist is wet, then 800 gravity carries it
    // 109^2 / 1600 = 7.4 units higher before it drops back in.
    expect(lowest).toBeGreaterThan(-3);
    expect(lowest).toBeLessThan(0);
    expect(highest).toBeGreaterThan(6);
    expect(highest).toBeLessThan(10);
    expect(swimTicks).toBeGreaterThan(0);
    expect(airTicks).toBeGreaterThan(swimTicks);
  });

  it('with no input a swimmer sinks at 48 u/s with no gravity, and landing on the bottom costs no stamina', () => {
    const settings = makeSettings();
    settings.stamina.enabled = true;
    const player = new PlayerController(pool(400), settings, vec3(0, 250, 0));
    tick64(player, 128);
    expect(player.velocity.y).toBeCloseTo(-48, 9);
    expect(player.waterLevel).toBe(WATER_LEVEL.Eyes);

    let ticks = 0;
    while (!player.onGround && ticks++ < 64 * 10) player.tick(DT64);
    expect(player.onGround).toBe(true);
    expect(player.velocity.y).toBe(0);
    expect(player.stamina).toBe(0);
    // CheckFalling never ran. CBasePlayer::PostThink clears the fall speed of
    // a grounded player at the end of the command.
    expect(player.fallVelocity).toBe(0);
  });

  it('walks along the bottom at 200 (80% of 250) and stays on it', () => {
    const player = new PlayerController(pool(400), makeSettings(), vec3(0, 1, 0));
    tick64(player, 16);
    expect(player.onGround).toBe(true);
    player.input.forward = true;
    for (let i = 0; i < 64 * 4; i++) {
      player.tick(DT64);
      expect(player.onGround).toBe(true);
    }
    expect(player.horizontalSpeed).toBeCloseTo(200, 6);
    expect(player.origin.y).toBeLessThan(0.1);
  });

  it('wading: feet-deep water does not slow a runner, waist-deep water does', () => {
    const shallow = new PlayerController(pool(20), makeSettings(), vec3(0, 1, 0));
    shallow.input.forward = true;
    tick64(shallow, 64 * 4);
    expect(shallow.waterLevel).toBe(WATER_LEVEL.Feet);
    expect(shallow.horizontalSpeed).toBeCloseTo(250, 3);

    const waist = new PlayerController(pool(40), makeSettings(), vec3(0, 1, 0));
    waist.input.forward = true;
    tick64(waist, 64 * 4);
    expect(waist.waterLevel).toBe(WATER_LEVEL.Waist);
    expect(waist.onGround).toBe(true);
    expect(waist.horizontalSpeed).toBeCloseTo(200, 6);
  });

  it('jump off the bottom is a swim push that takes two ticks to leave the ground', () => {
    const player = new PlayerController(pool(400), makeSettings(), vec3(0, 1, 0));
    tick64(player, 16);
    expect(player.onGround).toBe(true);
    const floorY = player.origin.y;
    const rise = 109.0625 / 64; // 100 set by CheckJumpButton, dragged to 91.875, plus 17.1875

    // Tick 1 moves up 1.70 units. CategorizePosition looks 2 units down, still
    // finds the floor, and puts the player back on the ground at that height.
    player.input.jump = true;
    player.tick(DT64);
    expect(player.origin.y).toBeCloseTo(floorY + rise, 10);
    expect(player.onGround).toBe(true);
    expect(player.velocity.y).toBe(0);

    // Tick 2 does the same from there: 3.41 units up is out of reach of the floor.
    player.tick(DT64);
    expect(player.origin.y).toBeCloseTo(floorY + 2 * rise, 10);
    expect(player.onGround).toBe(false);
    expect(player.velocity.y).toBeCloseTo(109.0625, 10);
  });

  it('jump in waist-deep water only hops, nowhere near the 57 unit jump', () => {
    const player = new PlayerController(pool(40), makeSettings({ autobhop: false }), vec3(0, 1, 0));
    tick64(player, 16);
    player.input.jump = true;
    let apex = 0;
    let fastest = 0;
    for (let i = 0; i < 64; i++) {
      player.tick(DT64);
      apex = Math.max(apex, player.origin.y);
      fastest = Math.max(fastest, player.velocity.y);
    }
    expect(fastest).toBeCloseTo(109.0625, 10);
    expect(apex).toBeGreaterThan(5);
    expect(apex).toBeLessThan(20);
  });

  it('a dive loses speed to drag alone: no gravity under water', () => {
    const player = new PlayerController(deepWater(), makeSettings(), vec3(0, -300, 0));
    player.velocity.y = -400;
    player.tick(DT64);
    expect(player.velocity.y).toBeCloseTo(-400 * (1 - 5.2 / 64), 10);
    player.tick(DT64);
    expect(player.velocity.y).toBeCloseTo(-400 * (1 - 5.2 / 64) ** 2, 10);
  });

  it('crossing the surface fast skips the second half of gravity that tick', () => {
    // Waist probe starts 0.5 above the water: this tick is an air tick.
    const player = new PlayerController(deepWater(), makeSettings(), vec3(0, -35.5, 0));
    player.velocity.y = -200;
    player.tick(DT64);
    // Moved 3.2 units, so the end-of-tick CheckWater looks again and finds the waist wet.
    expect(player.waterLevel).toBe(WATER_LEVEL.Waist);
    expect(player.velocity.y).toBe(-200 - 6.25);
  });

  it('crossing it slowly does not: the water sample is reused within a unit, so full gravity applies', () => {
    const player = new PlayerController(deepWater(), makeSettings(), vec3(0, -35.5, 0));
    player.velocity.y = -40;
    player.tick(DT64);
    // Moved 0.72 units. The waist probe is under water now, but every
    // CheckWater this tick answers with the sample taken at its start.
    expect(player.origin.y + 36).toBeLessThan(0);
    expect(player.waterLevel).toBe(WATER_LEVEL.Feet);
    expect(player.velocity.y).toBe(-40 - 12.5);
    // Next tick starts with fresh samples and swims.
    player.tick(DT64);
    expect(player.waterLevel).toBe(WATER_LEVEL.Waist);
    expect(player.velocity.y).toBeCloseTo(-52.5 * (1 - 5.2 / 64), 10);
  });

  it('a world with no water volumes never reports a water level', () => {
    const player = new PlayerController(makeWorld(), makeSettings(), vec3(0, 100, 0));
    run(player, 64);
    expect(player.waterLevel).toBe(WATER_LEVEL.NotInWater);
    expect(player.waterJumpTime).toBe(0);
  });

  it('respawn clears the water state', () => {
    const player = new PlayerController(deepWater(), makeSettings(), vec3(0, 100, 0));
    player.waterLevel = WATER_LEVEL.Eyes;
    player.waterJumpTime = 1500;
    player.waterJumpVel.z = -50;
    player.respawn();
    expect(player.waterLevel).toBe(WATER_LEVEL.NotInWater);
    expect(player.waterJumpTime).toBe(0);
    expect(player.waterJumpVel.z).toBe(0);
  });
});

describe('respawn', () => {
  /** Every field except the view angles, key state, the clock, the tick log and scratch. */
  function lifeState(player: PlayerController): Record<string, unknown> {
    const {
      world, settings, log, yaw, pitch, input, oldJump, time, waterProbes, contactsThisTick,
      wishDir, moveEnd, tmpA, tmpB, traceResult, ...life
    } = player;
    return Object.fromEntries(Object.entries(life).filter(([name]) => name !== 'tickHistory'));
  }

  it('leaves the state of a new player', () => {
    const settings = makeSettings({ viewPunch: true });
    const spawn = vec3(0, 600, 0);
    const player = new PlayerController(makeWorld(), settings, spawn);
    player.input.forward = true;
    run(player, 256);
    expect(player.onGround).toBe(true);
    player.input.duck = true;
    run(player, 64);
    expect(player.ducked).toBe(true);
    expect(player.fullDuckZ).not.toBe(0);
    // Counters and flags this life did not reach.
    player.surfing = true;
    player.surfedSinceGrounded = true;
    player.landPunch = 5;
    player.fallVelocity = 500;
    player.stuckTicks = 7;
    player.blockedTicks = 2;
    set(player.groundNormal, 0, 0.8, 0.6);

    player.respawn();
    expect(lifeState(player)).toEqual(lifeState(new PlayerController(makeWorld(), settings, spawn)));
  });

  it('the camera starts at standing height after dying ducked, also through the reset key', () => {
    const player = new PlayerController(makeWorld(), makeSettings(), vec3(0, 5, 0));
    player.input.duck = true;
    run(player, 128);
    expect(player.currEye).toBe(EYE_DUCK);
    player.input.duck = false;
    player.input.reset = true;
    player.tick(DT);
    expect(player.prevEye).toBe(EYE_STAND);
    expect(player.currEye).toBe(EYE_STAND);
  });
});

// CGameMovement::PlayerMove: CheckParameters fixes mv->m_flMaxSpeed from the
// state the command arrives with, ReduceTimers recovers stamina after it, the
// fall speed is sampled before Duck(), and CBasePlayer::PostThink clears it
// for a grounded player once the command is done.
describe('tick order', () => {
  function grounded(settings: Settings): PlayerController {
    const player = new PlayerController(makeWorld(), settings, vec3(0, 0.03125, 0));
    run(player, 4);
    expect(player.onGround).toBe(true);
    return player;
  }

  it('the walk key lets a runner decelerate and only caps max speed below 155', () => {
    const settings = makeSettings();
    const player = grounded(settings);
    player.input.forward = true;
    run(player, 256);
    expect(player.horizontalSpeed).toBeGreaterThan(245);

    player.input.walk = true;
    let ticksToCap = 0;
    for (; ticksToCap < 512; ticksToCap++) {
      const speedBefore = player.horizontalSpeed;
      player.tick(DT);
      if (player.maxSpeed === settings.walkSpeed) {
        expect(speedBefore).toBeLessThan(settings.walkSpeed + 25);
        break;
      }
      expect(speedBefore).toBeGreaterThanOrEqual(settings.walkSpeed + 25);
      expect(player.maxSpeed).toBe(settings.runSpeed);
    }
    expect(ticksToCap).toBeGreaterThan(5); // not snapped to 130 on the press
    run(player, 256);
    expect(player.horizontalSpeed).toBeCloseTo(settings.walkSpeed, 3);
  });

  it('max speed uses the stamina the tick starts with, before it recovers', () => {
    const settings = makeSettings();
    settings.stamina.enabled = true;
    const player = grounded(settings);
    player.stamina = 40;
    player.tick(DT);
    expect(player.maxSpeed).toBeCloseTo(settings.runSpeed * 0.6 * 0.6, 10);
    expect(player.stamina).toBeCloseTo(40 - settings.stamina.recoveryRate * DT, 10);
  });

  it('the cost of a jump does not slow the tick it happens on', () => {
    const settings = makeSettings();
    settings.stamina.enabled = true;
    const player = grounded(settings);
    player.input.jump = true;
    player.tick(DT);
    expect(player.onGround).toBe(false);
    expect(player.stamina).toBeGreaterThan(20);
    expect(player.maxSpeed).toBe(settings.runSpeed);
    player.tick(DT);
    expect(player.maxSpeed).toBeLessThan(settings.runSpeed);
  });

  it('fall velocity is the downward speed the tick started with, and zero on the ground', () => {
    const player = new PlayerController(makeWorld(), makeSettings(), vec3(0, 200, 0));
    run(player, 20);
    const before = player.velocity.y;
    player.tick(DT);
    expect(before).toBeLessThan(0);
    expect(player.fallVelocity).toBe(-before);
    run(player, 256);
    expect(player.onGround).toBe(true);
    expect(player.fallVelocity).toBe(0);
  });
});
