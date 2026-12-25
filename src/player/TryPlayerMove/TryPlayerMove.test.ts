// Headless surf tests: build a 50° ramp exactly the way MapBuilder does
// (tilted box brush) and ride it. A working surf implementation keeps the
// player pinned to the face — no friction, never counted as grounded, and
// critically never dead-stopped by repeated same-plane clipping (the classic
// "sticking" failure at overbounce 1.0). Exercises tryPlayerMove's crease
// handling and overbounce selection.

import { describe, expect, it } from 'vitest';
import { vec3 } from '../../math/vec3';
import { World } from '../../physics/World/World';
import { brushFromAABB, brushFromOrientedBox } from '../../physics/Collision/Collision';
import { PlayerController } from '../PlayerController';
import { WATER_LEVEL } from '../CheckWater/CheckWater.config';
import type { WaterLevel } from '../CheckWater/CheckWater.types';
import { tryPlayerMove } from './TryPlayerMove';
import { DEFAULT_SETTINGS } from '../../settings/Settings';
import type { Settings } from '../../settings/Settings';

const DT = 1 / 128;

function makeSettings(overrides: Partial<Settings> = {}): Settings {
  return { ...structuredClone(DEFAULT_SETTINGS), ...overrides };
}

/**
 * 50° face like MapBuilder.ramp(0, -run, 0, 50, ...), but very wide (x is the
 * ride direction) so tests can ride it for seconds without falling off an end.
 */
function surfWorld(): World {
  const world = new World();
  const t = (50 * Math.PI) / 180;
  const L = 280;
  const ax = vec3(1, 0, 0);
  const ay = vec3(0, Math.cos(t), -Math.sin(t));
  const az = vec3(0, Math.sin(t), Math.cos(t));
  const foot = vec3(0, 0, -L * Math.cos(t));
  const center = vec3(
    foot.x + az.x * (L / 2) - ay.x * 4,
    foot.y + az.y * (L / 2) - ay.y * 4,
    foot.z + az.z * (L / 2) - ay.z * 4,
  );
  world.solids.push(brushFromOrientedBox(center, vec3(8192, 8, L / 2), ax, ay, az));
  return world;
}

describe('surfing', () => {
  it('does not freeze at the epsilon fixed point (exact captured state)', () => {
    // Full-precision state captured from a live freeze: resting at exactly
    // DIST_EPSILON off the face with velocity clipped exactly parallel.
    // Float noise in the trace endpoint used to produce femto-fraction
    // phantom hits here, pinning the position while gravity pumped velocity.
    const world = surfWorld();
    const player = new PlayerController(
      world,
      makeSettings(),
      vec3(0, 133.05351157766984, -89.59780135568705),
    );
    player.velocity.y = -236.02081025578147;
    player.velocity.z = -195.42278848836006;

    const startZ = player.origin.z;
    for (let i = 0; i < 64; i++) player.tick(DT);
    // The slide must actually integrate — well over 50 units of travel in
    // half a second at these speeds.
    expect(startZ - player.origin.z).toBeGreaterThan(50);
    const speed = Math.hypot(player.velocity.x, player.velocity.y, player.velocity.z);
    expect(speed).toBeGreaterThan(200);
  });

  it('a straight drop onto the face converts to along-plane slide (no stick)', () => {
    const player = new PlayerController(surfWorld(), makeSettings(), vec3(0, 200, -80));
    player.velocity.y = -200;
    for (let i = 0; i < 128; i++) player.tick(DT);
    expect(player.onGround).toBe(false);
    // Gravity's along-plane component keeps accelerating the slide.
    expect(player.horizontalSpeed).toBeGreaterThan(150);
    expect(player.velocity.y).toBeLessThan(0);
  });

  it('rides the face for seconds while strafing into it, holding speed', () => {
    // Spawn low on the face — strafe-pumping climbs ~20 u/s, and starting
    // high would legitimately summit the test ramp's ridge and stand on it.
    const player = new PlayerController(surfWorld(), makeSettings(), vec3(0, 100, -140));
    // View along +x; strafe-right pushes +z, into the face.
    player.yaw = -90;
    player.input.right = true;
    player.velocity.x = 150;

    let stuckTicks = 0;
    let groundedTicks = 0;
    for (let i = 0; i < 384; i++) {
      // 3 seconds
      player.tick(DT);
      if (i > 30) {
        if (player.horizontalSpeed < 5) stuckTicks++;
        if (player.onGround) groundedTicks++;
      }
    }

    // The regression this guards: duplicate clip planes used to zero the
    // velocity within a few contacts ("surf is cooked").
    expect(stuckTicks).toBe(0);
    expect(groundedTicks).toBe(0);
    // Pure into-face strafe holds position and speed (no friction bleed);
    // along-track gains would come from carving, not from this input.
    expect(player.horizontalSpeed).toBeGreaterThan(140);
    // Still held on the face — not dumped below the foot.
    expect(player.origin.y).toBeGreaterThan(0);
  });

  it('transitions smoothly from the ramp base onto the floor (buried foot)', () => {
    // Map-accurate setup: 50° face with its foot sunk 32u below a floor at
    // y=0, exactly like MapBuilder.ramp(). This guards the phantom-strip
    // regression: an unburied foot leaves hull-expanded collision protruding
    // past the visible base, causing invisible bumps, tunneling, and stops.
    const world = new World();
    const t = (50 * Math.PI) / 180;
    const L = 280;
    const ax = vec3(1, 0, 0);
    const ay = vec3(0, Math.cos(t), -Math.sin(t));
    const az = vec3(0, Math.sin(t), Math.cos(t));
    const foot = vec3(0, -32, -L * Math.cos(t));
    const center = vec3(
      foot.x + az.x * (L / 2) - ay.x * 4,
      foot.y + az.y * (L / 2) - ay.y * 4,
      foot.z + az.z * (L / 2) - ay.z * 4,
    );
    world.solids.push(brushFromOrientedBox(center, vec3(4096, 8, L / 2), ax, ay, az));
    world.solids.push(
      brushFromOrientedBox(vec3(0, -32, 0), vec3(8192, 32, 8192), vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)),
    );

    // Start high on the face and ride it all the way down and out.
    const player = new PlayerController(world, makeSettings(), vec3(0, 160, -60));
    player.velocity.y = -100;
    let landedTick = -1;
    for (let i = 0; i < 384; i++) {
      player.tick(DT);
      // Never tunnel into the floor or the ramp interior.
      expect(player.origin.y).toBeGreaterThan(-1);
      if (player.onGround && landedTick === -1) {
        landedTick = i;
        // The moment of touchdown: the along-ramp slide carried through the
        // base onto the floor with its horizontal speed intact — no phantom
        // bumper, no dead stop. (Friction takes over afterwards; that's
        // normal ground movement.)
        expect(player.horizontalSpeed).toBeGreaterThan(150);
      }
    }
    expect(landedTick).toBeGreaterThan(30); // spent real time surfing first
    expect(player.onGround).toBe(true);
  });

  it('pumping the strafe against the face never zeroes velocity (aa 800 worst case)', () => {
    const player = new PlayerController(
      surfWorld(),
      makeSettings({ airAccelerate: 800 }),
      vec3(0, 140, -100),
    );
    player.yaw = -90;
    player.input.right = true;
    player.velocity.x = 80;
    for (let i = 0; i < 384; i++) {
      player.tick(DT);
      if (i > 40) {
        expect(player.horizontalSpeed).toBeGreaterThan(5);
      }
    }
  });
});

describe('wall contact (overbounce 1, allFraction)', () => {
  function wallWorld(): World {
    const world = new World();
    // Vertical wall: solid for x >= 100.
    world.solids.push(brushFromAABB(vec3(100, -512, -4096), vec3(200, 4096, 4096)));
    return world;
  }

  it('slides along an airborne first impact at full along-wall speed (no 1.001 bleed)', () => {
    const player = new PlayerController(wallWorld(), makeSettings(), vec3(82, 500, 0));
    player.velocity.x = 600;
    player.velocity.z = 200;
    player.tick(DT);
    expect(player.velocity.z).toBeCloseTo(200, 6);
    expect(player.velocity.x).toBeLessThanOrEqual(0.05);
  });

  it('zeroes velocity when the player cannot move at all this tick', () => {
    const world = wallWorld();
    const player = new PlayerController(world, makeSettings(), vec3(83.96875, 500, 0)); // flush against the wall
    player.velocity.x = 600;
    player.tick(DT);
    expect(player.horizontalSpeed).toBeLessThan(1);
  });
});


describe('ramp seams (seam lift)', () => {
  const NY = 0.57; // ramp face normal.y: steep enough to surf
  const NZ = Math.sqrt(1 - NY * NY);
  const HEIGHT = 512;
  const SEGMENT = 128;
  const SPEED = 800;

  /**
   * A long ramp built from many short brushes, faces +z, ridden along x. Every
   * other brush sits `lip` units higher along its normal, like the float hull
   * seams of the CS2 import (lips of 0.001 to 0.25 units on jukecity).
   */
  function seamRamp(lip: number): World {
    const world = new World();
    const depth = (HEIGHT * NY) / NZ;
    for (let x = -4096, i = 0; x < 4096; x += SEGMENT, i++) {
      const lift = i % 2 === 0 ? 0 : lip;
      world.solids.push({
        planes: [
          { normal: vec3(0, NY, NZ), dist: lift },
          { normal: vec3(0, -1, 0), dist: 0 },
          { normal: vec3(0, 0, -1), dist: depth },
          { normal: vec3(1, 0, 0), dist: x + SEGMENT },
          { normal: vec3(-1, 0, 0), dist: -x },
          { normal: vec3(0, 1, 0), dist: HEIGHT + lift },
          { normal: vec3(0, 0, 1), dist: lift },
        ],
        min: vec3(x, 0, -depth),
        max: vec3(x + SEGMENT, HEIGHT + 1, 1),
      });
    }
    return world;
  }

  /** Ride +x across the seams, strafing into the face. Returns the worst one-tick horizontal speed loss. */
  function ride(world: World): { worstLoss: number; distance: number } {
    // Hull corner (z = -16, y = 0) half a unit off the face at mid height.
    const y = HEIGHT * 0.6;
    const start = vec3(-3000.37, y, -(y * NY) / NZ + 16 + 0.5);
    const player = new PlayerController(world, makeSettings(), start);
    player.velocity.x = SPEED;
    player.yaw = -90; // looking +x: strafe right pushes -z, into the face
    player.input.left = true;
    let worstLoss = 0;
    let previous = player.horizontalSpeed;
    for (let i = 0; i < 256; i++) {
      player.tick(DT);
      worstLoss = Math.max(worstLoss, previous - player.horizontalSpeed);
      previous = player.horizontalSpeed;
    }
    expect(player.onGround).toBe(false);
    return { worstLoss, distance: player.origin.x - start.x };
  }

  it('crosses exactly coplanar seams without losing speed', () => {
    const { worstLoss, distance } = ride(seamRamp(0));
    expect(worstLoss).toBeLessThan(1);
    expect(distance).toBeGreaterThan(SPEED * 256 * DT * 0.99);
  });

  for (const lip of [0.04, 0.1, 0.25]) {
    it(`crosses ${lip}u seam lips without stopping`, () => {
      const { worstLoss, distance } = ride(seamRamp(lip));
      expect(worstLoss).toBeLessThan(1);
      expect(distance).toBeGreaterThan(SPEED * 256 * DT * 0.99);
    });
  }

  /** Slide +x along the face with tryPlayerMove alone, pressed into it. Returns the distance covered. */
  function slide(waterLevel: WaterLevel): number {
    const y = HEIGHT * 0.6;
    const start = vec3(-3000.37, y, -(y * NY) / NZ + 16 + 0.5);
    const player = new PlayerController(seamRamp(0.25), makeSettings(), start);
    player.waterLevel = waterLevel;
    for (let i = 0; i < 64; i++) {
      player.velocity.x = SPEED;
      player.velocity.z = -50;
      tryPlayerMove(player, DT);
    }
    return player.origin.x - start.x;
  }

  it('is for dry surfing only: a swimmer is stopped by a lip, as in Source', () => {
    // The first raised segment starts at x = -2944, 40 units ahead of the hull.
    expect(slide(WATER_LEVEL.Feet)).toBeGreaterThan(SPEED * 64 * DT * 0.99);
    expect(slide(WATER_LEVEL.Waist)).toBeLessThan(41);
  });

  describe('after a respawn', () => {
    const SPAWN = vec3(0, 2000, 0);

    /** A seam ramp to surf, and by the spawn a box 0.1u above the feet that only a seam lift clears. */
    function rampAndLip(): World {
      const world = seamRamp(0);
      world.solids.push(brushFromAABB(vec3(17, SPAWN.y - 64, -512), vec3(512, SPAWN.y + 0.1, 512)));
      return world;
    }

    /** Really surf the ramp for half a second, then respawn. */
    function surfThenRespawn(): PlayerController {
      const player = new PlayerController(rampAndLip(), makeSettings(), SPAWN);
      const y = HEIGHT * 0.6;
      player.origin = vec3(-3000.37, y, -(y * NY) / NZ + 16 + 0.5);
      player.velocity.x = SPEED;
      player.yaw = -90;
      player.input.left = true;
      for (let i = 0; i < 64; i++) player.tick(DT);
      expect(player.surfing).toBe(true);
      player.input.left = false;
      player.respawn();
      return player;
    }

    it('surfing is false at once', () => {
      const player = surfThenRespawn();
      expect(player.surfing).toBe(false);
      expect(player.surfedSinceGrounded).toBe(false);
    });

    it('a launch on the first tick hits a lip exactly as a new player does', () => {
      const fresh = new PlayerController(rampAndLip(), makeSettings(), SPAWN);
      const respawned = surfThenRespawn();
      for (const player of [fresh, respawned]) {
        player.velocity.x = SPEED;
        player.tick(DT);
      }
      expect(fresh.origin.x).toBeLessThan(1); // stopped by the lip
      expect(respawned.origin).toEqual(fresh.origin);
      expect(respawned.velocity).toEqual(fresh.velocity);
    });

    it('a surf contact that records no ramp does not bring back the old one', () => {
      const fresh = new PlayerController(rampAndLip(), makeSettings(), SPAWN);
      const respawned = surfThenRespawn();
      for (const player of [fresh, respawned]) {
        // Swimmers and grounded players set `surfing` without a ramp memory.
        player.surfing = true;
        player.velocity.x = SPEED;
        tryPlayerMove(player, DT);
      }
      expect(respawned.origin).toEqual(fresh.origin);
      expect(respawned.velocity).toEqual(fresh.velocity);
    });
  });

  it('still stops at a real wall across the ramp', () => {
    const world = seamRamp(0);
    world.solids.push(brushFromAABB(vec3(-2800, -64, -1024), vec3(-2780, 1024, 64)));
    const start = vec3(-3000.37, HEIGHT * 0.6, -((HEIGHT * 0.6 * NY) / NZ) + 16 + 0.5);
    const player = new PlayerController(world, makeSettings(), start);
    player.velocity.x = SPEED;
    player.yaw = -90;
    player.input.left = true;
    for (let i = 0; i < 128; i++) player.tick(DT);
    expect(player.origin.x).toBeLessThan(-2800 - 15);
    expect(Math.abs(player.velocity.x)).toBeLessThan(1);
  });
});

// Source re-tests the end of every completed sweep with a hull that does not
// move, and refuses the move when that says solid. The two tests only
// disagree through rounding, so the world here is rigged to make them.
describe('end of move stuck test', () => {
  class SolidAtTheEnd extends World {
    override isPositionFree(): boolean {
      return false;
    }
  }

  it('a completed sweep whose end tests as solid does not move the player and stops them', () => {
    const player = new PlayerController(new SolidAtTheEnd(), makeSettings(), vec3(0, 100, 0));
    player.velocity.x = 200;
    tryPlayerMove(player, DT);
    expect(player.origin).toEqual(vec3(0, 100, 0));
    expect(player.velocity).toEqual(vec3(0, 0, 0));
  });

  it('with a free end the same move goes through', () => {
    const player = new PlayerController(new World(), makeSettings(), vec3(0, 100, 0));
    player.velocity.x = 200;
    tryPlayerMove(player, DT);
    expect(player.origin.x).toBeCloseTo(200 * DT, 12);
    expect(player.velocity.x).toBe(200);
  });
});
