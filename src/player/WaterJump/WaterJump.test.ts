// CGameMovement::CheckWaterJump / WaterJump: nudging a ledge while waist-deep
// starts a two second hop out of the water. The pool here has its surface at
// y = 100, and a ledge whose face is the plane z = -256, facing +Z.

import { describe, expect, it } from 'vitest';
import { vec3 } from '../../math/vec3';
import { brushFromAABB } from '../../physics/Collision/Collision';
import { World } from '../../physics/World/World';
import { DEFAULT_SETTINGS } from '../../settings/Settings';
import { checkWater } from '../CheckWater/CheckWater';
import { WATER_LEVEL } from '../CheckWater/CheckWater.config';
import { PlayerController } from '../PlayerController';
import { checkWaterJump, waterJump } from './WaterJump';

const DT = 1 / 64;
const SURFACE = 100;
const LEDGE_FACE_Z = -256;

function pool(ledgeTop: number): World {
  const world = new World();
  world.solids.push(brushFromAABB(vec3(-512, -64, -4096), vec3(512, 0, 512))); // floor
  world.solids.push(brushFromAABB(vec3(-512, 0, -4096), vec3(512, ledgeTop, LEDGE_FACE_Z)));
  world.water.push(brushFromAABB(vec3(-512, 0, LEDGE_FACE_Z), vec3(512, SURFACE, 512)));
  return world;
}

/**
 * Feet at y = 50: waist probe at 86 (wet), eyes at 114 (dry). Facing the
 * ledge (yaw 0 looks down -Z) with the hull front `gap` units from its face.
 */
function swimmerAtLedge(ledgeTop = SURFACE + 8, gap = 10): PlayerController {
  const p = new PlayerController(pool(ledgeTop), structuredClone(DEFAULT_SETTINGS), vec3(0, 50, LEDGE_FACE_Z + 16 + gap));
  checkWater(p);
  return p;
}

function expectJumpStarted(p: PlayerController): void {
  expect(p.velocity.y).toBe(256);
  expect(p.waterJumpTime).toBe(2000);
}

function expectNoJump(p: PlayerController, velocityY = 0): void {
  expect(p.velocity.y).toBe(velocityY);
  expect(p.waterJumpTime).toBe(0);
}

describe('checkWaterJump', () => {
  it('starts from exactly waist-deep in this setup', () => {
    expect(swimmerAtLedge().waterLevel).toBe(WATER_LEVEL.Waist);
  });

  it('throws the player up at 256 for 2000 ms and stores a 50 u/s push into the wall', () => {
    const p = swimmerAtLedge();
    checkWaterJump(p);
    expectJumpStarted(p);
    expect(p.waterJumpVel.x).toBeCloseTo(0, 12);
    expect(p.waterJumpVel.z).toBe(-50);
  });

  it('reaches a wall up to 24 units ahead', () => {
    const near = swimmerAtLedge(SURFACE + 8, 23.9);
    checkWaterJump(near);
    expectJumpStarted(near);

    const far = swimmerAtLedge(SURFACE + 8, 24.1);
    checkWaterJump(far);
    expectNoJump(far);
    expect(far.waterJumpVel.z).toBe(0);
  });

  it('needs open space 8 units above the eyes: the ledge top must be under feet + 72', () => {
    // Feet at 50, eyes at 114, second sweep starts at 122.
    const fits = swimmerAtLedge(121);
    checkWaterJump(fits);
    expectJumpStarted(fits);

    const tooHigh = swimmerAtLedge(123);
    checkWaterJump(tooHigh);
    expectNoJump(tooHigh);
    // The push is stored as soon as the wall is found, jump or no jump.
    expect(tooHigh.waterJumpVel.z).toBe(-50);
  });

  it('a ducked swimmer measures from the ducked eyes (46)', () => {
    // Feet at 50, ducked eyes at 96, second sweep starts at 104.
    const duck = (ledgeTop: number): PlayerController => {
      const p = swimmerAtLedge(ledgeTop);
      p.ducked = true;
      p.duckFlag = true;
      p.duckFrac = 1;
      return p;
    };
    const fits = duck(103);
    checkWaterJump(fits);
    expectJumpStarted(fits);

    const tooHigh = duck(105);
    checkWaterJump(tooHigh);
    expectNoJump(tooHigh);
  });

  it('does not hop out right after jumping in (sinking faster than 180)', () => {
    const slow = swimmerAtLedge();
    slow.velocity.y = -180;
    checkWaterJump(slow);
    expectJumpStarted(slow);

    const fast = swimmerAtLedge();
    fast.velocity.y = -180.5;
    checkWaterJump(fast);
    expectNoJump(fast, -180.5);
  });

  it('does not pop forward when backing away from the view direction', () => {
    const backing = swimmerAtLedge();
    backing.velocity.z = 10; // facing -Z, moving +Z
    checkWaterJump(backing);
    expectNoJump(backing);

    const approaching = swimmerAtLedge();
    approaching.velocity.z = -10;
    checkWaterJump(approaching);
    expectJumpStarted(approaching);
  });

  it('looks along the view yaw only: pitch is ignored, facing away finds no wall', () => {
    const lookingUp = swimmerAtLedge();
    lookingUp.pitch = 85;
    checkWaterJump(lookingUp);
    expectJumpStarted(lookingUp);

    const facingAway = swimmerAtLedge();
    facingAway.yaw = 180;
    checkWaterJump(facingAway);
    expectNoJump(facingAway);
  });

  it('leaves a water jump already in progress alone', () => {
    const p = swimmerAtLedge();
    p.waterJumpTime = 500;
    checkWaterJump(p);
    expect(p.waterJumpTime).toBe(500);
    expect(p.velocity.y).toBe(0);
  });
});

describe('waterJump', () => {
  function jumping(time: number): PlayerController {
    const p = swimmerAtLedge();
    p.waterJumpTime = time;
    p.waterJumpVel.x = 30;
    p.waterJumpVel.z = -40;
    p.velocity.x = 5;
    p.velocity.y = 200;
    p.velocity.z = 5;
    return p;
  }

  it('counts the timer down in milliseconds and holds the stored horizontal velocity', () => {
    const p = jumping(2000);
    waterJump(p, DT);
    expect(p.waterJumpTime).toBe(2000 - 1000 / 64);
    expect(p.velocity.x).toBe(30);
    expect(p.velocity.y).toBe(200);
    expect(p.velocity.z).toBe(-40);
  });

  it('ends when the timer runs out, still applying the push that tick', () => {
    const p = jumping(10);
    waterJump(p, DT);
    expect(p.waterJumpTime).toBe(0);
    expect(p.velocity.x).toBe(30);
    expect(p.velocity.z).toBe(-40);
  });

  it('ends as soon as the feet are out of the water', () => {
    const p = jumping(1500);
    p.waterLevel = WATER_LEVEL.NotInWater;
    waterJump(p, DT);
    expect(p.waterJumpTime).toBe(0);
  });

  it('clamps an oversized timer to 10000 ms first', () => {
    const p = jumping(50000);
    waterJump(p, DT);
    expect(p.waterJumpTime).toBe(10000 - 1000 / 64);
  });
});

describe('water jump through the full tick', () => {
  it('hops out of the pool onto the ledge', () => {
    const p = swimmerAtLedge();
    p.input.forward = true;

    // Tick 1: the jump starts, then the swim move drags the 256 down once.
    p.tick(DT);
    expect(p.waterJumpTime).toBe(2000);
    expect(p.velocity.y).toBeCloseTo(256 * (1 - 5.2 / 64), 10);
    expect(p.onGround).toBe(false);

    // Tick 2: waist still under water, so no gravity at all, and the
    // horizontal velocity is the stored push, not the swim input.
    const risingSpeed = p.velocity.y;
    p.tick(DT);
    expect(p.waterJumpTime).toBe(2000 - 1000 / 64);
    expect(p.velocity.y).toBe(risingSpeed);
    expect(p.velocity.z).toBe(-50);
    expect(p.velocity.x).toBeCloseTo(0, 12);

    // From here on: no gravity while the waist probe is wet, then only the
    // first half of gravity (StartGravity, never FinishGravity) until the
    // feet probe is dry and the jump ends.
    let halfGravityTicks = 0;
    for (let i = 0; i < 64 && p.waterJumpTime !== 0; i++) {
      const before = p.velocity.y;
      const waistWet = p.origin.y + 36 <= SURFACE;
      const feetWet = p.origin.y + 1 <= SURFACE;
      p.tick(DT);
      if (waistWet) expect(p.velocity.y).toBe(before);
      else {
        expect(p.velocity.y).toBe(before - (0.5 * 800) / 64);
        halfGravityTicks++;
      }
      if (!feetWet) expect(p.waterJumpTime).toBe(0);
    }
    expect(halfGravityTicks).toBeGreaterThan(3);
    expect(p.waterJumpTime).toBe(0);

    for (let i = 0; i < 96; i++) p.tick(DT);
    expect(p.onGround).toBe(true);
    expect(p.origin.y).toBeCloseTo(SURFACE + 8, 1);
    expect(p.origin.z).toBeLessThan(LEDGE_FACE_Z);
    expect(p.waterLevel).toBe(WATER_LEVEL.NotInWater);
  });

  it('holding jump on the starting tick takes dt seconds off the millisecond timer (CheckJumpButton)', () => {
    const p = swimmerAtLedge();
    p.input.jump = true;
    p.tick(DT);
    expect(p.waterJumpTime).toBe(2000 - DT);
    // No swim-jump 100 that tick: the water jump's 256 stands (dragged once, plus the held-jump swim push).
    expect(p.velocity.y).toBeGreaterThan(230);
  });

  it('does not start when fully submerged', () => {
    const p = swimmerAtLedge();
    p.origin.y = 20; // eyes at 84: under water
    p.input.forward = true;
    p.tick(DT);
    expect(p.waterJumpTime).toBe(0);
  });
});
