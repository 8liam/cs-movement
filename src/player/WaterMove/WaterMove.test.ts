// CGameMovement::WaterMove, checked against numbers worked out by hand from
// the C++ at 64 tick (dt = 1/64), where sv_friction 5.2 and sv_accelerate 5.5
// give short exact values:
//   friction keeps 1 - 5.2/64 = 0.91875 of the speed each tick
//   acceleration adds up to 5.5 * wishspeed / 64 per tick
//   wishspeed is min(|wishvel|, maxspeed) * 0.8

import { describe, expect, it } from 'vitest';
import { length, vec3 } from '../../math/vec3';
import { brushFromAABB } from '../../physics/Collision/Collision';
import { World } from '../../physics/World/World';
import { DEFAULT_SETTINGS } from '../../settings/Settings';
import { commandMaxSpeed, cropMaxSpeedForDuck } from '../CurrentMaxSpeed/CurrentMaxSpeed';
import { PlayerController } from '../PlayerController';
import { waterMove } from './WaterMove';
import { PLAYER_MAX_SPEED } from '../../constants';
import { WATER_MOVE_SPEED_MULTIPLIER, WATER_SINK_SPEED } from './WaterMove.config';

const DT = 1 / 64;
const KEPT = 1 - 5.2 / 64; // 0.91875
const SWIM_ACCEL = (5.5 * 200) / 64; // 17.1875: first tick at wishspeed 200
const SINK_ACCEL = (5.5 * 48) / 64; // 4.125: first tick at wishspeed 48

function openWater(): World {
  const world = new World();
  world.water.push(brushFromAABB(vec3(-8192, -8192, -8192), vec3(8192, 0, 8192)));
  return world;
}

/** Fully submerged, at rest, facing -Z. */
function swimmer(world = openWater()): PlayerController {
  return new PlayerController(world, structuredClone(DEFAULT_SETTINGS), vec3(0, -500, 0));
}

/** One swim tick with the max speed the tick would have chosen for this state. */
function swimTick(player: PlayerController): void {
  player.maxSpeed = commandMaxSpeed(player);
  cropMaxSpeedForDuck(player);
  waterMove(player, DT);
}

function swim(player: PlayerController, ticks: number): void {
  for (let i = 0; i < ticks; i++) swimTick(player);
}

describe('waterMove constants', () => {
  it('match the C++', () => {
    expect(PLAYER_MAX_SPEED).toBe(260);
    expect(WATER_SINK_SPEED).toBe(60);
    expect(WATER_MOVE_SPEED_MULTIPLIER).toBe(0.8);
  });
});

describe('waterMove with no input', () => {
  it('drifts down: 60 of downward wish, cut to 48', () => {
    const p = swimmer();
    swimTick(p);
    expect(p.velocity.y).toBe(-SINK_ACCEL);
    expect(p.velocity.x).toBe(0);
    expect(p.velocity.z).toBe(0);
    expect(p.origin.y).toBe(-500 - SINK_ACCEL * DT);
  });

  it('settles at a sink speed of exactly 48', () => {
    const p = swimmer();
    swim(p, 320);
    expect(p.velocity.y).toBeCloseTo(-48, 10);
  });

  it('applies drag to the whole velocity and no gravity', () => {
    const p = swimmer();
    p.velocity.x = 300;
    p.velocity.y = -400;
    swimTick(p);
    // 500 u/s is far above the 48 wish speed, so nothing is added back.
    expect(p.velocity.x).toBeCloseTo(300 * KEPT, 10);
    expect(p.velocity.y).toBeCloseTo(-400 * KEPT, 10);
  });

  it('stops dead once drag takes the speed under 0.1', () => {
    const p = swimmer();
    p.velocity.x = 0.105; // 0.105 * 0.91875 = 0.0965
    swimTick(p);
    expect(p.velocity.x).toBe(0);
    expect(p.velocity.y).toBe(-SINK_ACCEL);
  });
});

describe('waterMove swimming', () => {
  it('accelerates along the view and tops out at 80% of max speed', () => {
    const p = swimmer();
    p.input.forward = true;
    swimTick(p);
    expect(p.velocity.z).toBeCloseTo(-SWIM_ACCEL, 10);
    expect(p.velocity.x).toBeCloseTo(0, 10);
    expect(p.velocity.y).toBe(0);
    swim(p, 320);
    expect(p.velocity.z).toBeCloseTo(-200, 9);
    expect(length(p.velocity)).toBeCloseTo(200, 9);
  });

  it('a diagonal swims at the same 200, split evenly', () => {
    const p = swimmer();
    p.input.forward = true;
    p.input.right = true;
    swim(p, 320);
    expect(p.velocity.x).toBeCloseTo(200 * Math.SQRT1_2, 9);
    expect(p.velocity.z).toBeCloseTo(-200 * Math.SQRT1_2, 9);
    expect(p.velocity.y).toBeCloseTo(0, 9);
  });

  it('follows the view pitch down with no extra lift', () => {
    const p = swimmer();
    p.pitch = -30;
    p.input.forward = true;
    swimTick(p);
    expect(p.velocity.y).toBeCloseTo(-SWIM_ACCEL * 0.5, 10);
    expect(p.velocity.z).toBeCloseTo(-SWIM_ACCEL * Math.cos(Math.PI / 6), 10);
  });

  it('exaggerates upward movement: looking up 30 degrees swims up at 60', () => {
    // wishvel = 250 * forward + up * clamp(250 * 0.5 * 2, 0, 260)
    //         = (0, 125 + 250, -216.5): 60 degrees above the horizon.
    const p = swimmer();
    p.pitch = 30;
    p.input.forward = true;
    swimTick(p);
    expect(p.velocity.y).toBeCloseTo(SWIM_ACCEL * Math.sin(Math.PI / 3), 10);
    expect(p.velocity.z).toBeCloseTo(-SWIM_ACCEL * 0.5, 10);
  });

  it('backing up while looking down gets the same lift (forwardmove * forward.z is positive)', () => {
    const p = swimmer();
    p.pitch = -30;
    p.input.back = true;
    swimTick(p);
    expect(p.velocity.y).toBeCloseTo(SWIM_ACCEL * Math.sin(Math.PI / 3), 10);
    expect(p.velocity.z).toBeCloseTo(SWIM_ACCEL * 0.5, 10);
  });

  it('caps the lift at 260', () => {
    // Looking up 80 degrees: 250 * sin(80) * 2 = 492 is clamped to 260.
    const p = swimmer();
    p.pitch = 80;
    p.input.forward = true;
    swimTick(p);
    const rad = (80 * Math.PI) / 180;
    const wishY = 250 * Math.sin(rad) + 260;
    const wishZ = -250 * Math.cos(rad);
    const wishLength = Math.hypot(wishY, wishZ);
    expect(p.velocity.y).toBeCloseTo((SWIM_ACCEL * wishY) / wishLength, 10);
    expect(p.velocity.z).toBeCloseTo((SWIM_ACCEL * wishZ) / wishLength, 10);
  });

  it('compares the wish speed with the total speed, so strafing cannot add speed', () => {
    const p = swimmer();
    p.velocity.z = -200;
    p.input.right = true; // wish along +X
    swimTick(p);
    // 200 -> 183.75 after drag; only the missing 16.25 is added, sideways.
    expect(p.velocity.z).toBeCloseTo(-183.75, 10);
    expect(p.velocity.x).toBeCloseTo(16.25, 10);
    expect(length(p.velocity)).toBeLessThan(200);
  });

  it('uses the current max speed: ducked 85 and walking 130, both cut to 80%', () => {
    const duck = swimmer();
    duck.ducked = true;
    duck.duckFlag = true;
    duck.duckFrac = 1;
    duck.input.forward = true;
    swim(duck, 320);
    expect(length(duck.velocity)).toBeCloseTo(85 * 0.8, 9);

    const walk = swimmer();
    walk.input.walk = true;
    walk.input.forward = true;
    swim(walk, 320);
    expect(length(walk.velocity)).toBeCloseTo(130 * 0.8, 9);
  });
});

describe('waterMove with jump held', () => {
  it('adds 260 of upward wish, capped to max speed', () => {
    const p = swimmer();
    p.input.jump = true;
    swimTick(p);
    expect(p.velocity.y).toBe(SWIM_ACCEL);
    swim(p, 320);
    expect(p.velocity.y).toBeCloseTo(200, 9);
  });

  it('mixes with the move keys before the cap', () => {
    // wishvel = (0, 260, -250), length 360.69, direction (0, 0.7208, -0.6931)
    const p = swimmer();
    p.input.jump = true;
    p.input.forward = true;
    swimTick(p);
    const wishLength = Math.hypot(260, 250);
    expect(p.velocity.y).toBeCloseTo((SWIM_ACCEL * 260) / wishLength, 10);
    expect(p.velocity.z).toBeCloseTo((SWIM_ACCEL * -250) / wishLength, 10);
  });

  it('never sinks: jump replaces the downward drift', () => {
    const p = swimmer();
    p.velocity.y = -48;
    p.input.jump = true;
    swimTick(p);
    expect(p.velocity.y).toBeCloseTo(-48 * KEPT + SWIM_ACCEL, 10);
  });
});

describe('waterMove surface friction', () => {
  it('scales both drag and acceleration (0.25 while rising with nothing underfoot)', () => {
    const p = swimmer();
    p.surfaceFriction = 0.25;
    p.velocity.y = 100;
    p.input.jump = true;
    swimTick(p);
    // 100 * (1 - 5.2 * 0.25 / 64) + 17.1875 * 0.25
    expect(p.velocity.y).toBeCloseTo(102.265625, 10);
  });
});

describe('waterMove collision', () => {
  /** Pool with a floor at y = 0, a 16 unit step from z = -50 back, and water up to y = 200. */
  function stepPool(): World {
    const world = new World();
    world.solids.push(brushFromAABB(vec3(-512, -64, -512), vec3(512, 0, 512)));
    world.solids.push(brushFromAABB(vec3(-512, 0, -512), vec3(512, 16, -50)));
    world.water.push(brushFromAABB(vec3(-512, 0, -512), vec3(512, 200, 512)));
    return world;
  }

  it('a swimmer with ground underfoot walks up a step', () => {
    const p = new PlayerController(stepPool(), structuredClone(DEFAULT_SETTINGS), vec3(0, 0.03125, -20));
    p.onGround = true;
    p.input.forward = true;
    swim(p, 64);
    expect(p.origin.z).toBeLessThan(-66);
    expect(p.origin.y).toBeGreaterThan(16);
    expect(p.origin.y).toBeLessThan(16.1);
  });

  it('a swimmer with no ground does not: the step is a wall', () => {
    const p = new PlayerController(stepPool(), structuredClone(DEFAULT_SETTINGS), vec3(0, 0.03125, -20));
    p.onGround = false;
    p.input.forward = true;
    swim(p, 64);
    expect(p.origin.z).toBeGreaterThan(-34.1); // hull front (16 ahead) held at the step face
    expect(p.origin.y).toBeLessThan(1);
    expect(p.velocity.z).toBeCloseTo(0, 10);
  });

  it('slides along a wall instead of stopping', () => {
    const world = openWater();
    world.solids.push(brushFromAABB(vec3(-512, -1024, -200), vec3(512, 0, -100))); // wall facing +Z
    const p = swimmer(world);
    p.origin.z = -80;
    p.yaw = -45; // facing -Z and +X
    p.input.forward = true;
    swim(p, 128);
    expect(p.origin.z).toBeGreaterThan(-84.1);
    expect(p.origin.x).toBeGreaterThan(100);
  });
});
