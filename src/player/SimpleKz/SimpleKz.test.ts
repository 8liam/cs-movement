import { describe, expect, it } from 'vitest';
import { vec3 } from '../../math/vec3';
import { brushFromAABB } from '../../physics/Collision/Collision';
import { World } from '../../physics/World/World';
import { SKZ_SETTINGS, VANILLA_SETTINGS } from '../../settings/Settings';
import type { Settings } from '../../settings/Settings';
import { PlayerController } from '../PlayerController';

const TICKS = 128;
const DT = 1 / TICKS;
const MAX = 276.54321;

function running(settings: Settings = SKZ_SETTINGS) {
  const world = new World();
  world.solids.push(brushFromAABB(vec3(-8192, -64, -8192), vec3(8192, 0, 8192)));
  const player = new PlayerController(world, structuredClone(settings), vec3(0, 0.1, 0));
  const run = (seconds: number, turn = 0): number => {
    for (let tick = 0; tick < Math.round(seconds * TICKS); tick++) {
      player.yaw += turn * DT;
      player.tick(DT);
    }
    return player.horizontalSpeed;
  };
  /** Jumps, lands with this speed, and presses jump again after some ticks on the ground. */
  const hop = (landing: number, wait: number, early = false): number => {
    player.input.jump = true;
    run(DT);
    player.input.jump = false;
    player.input.forward = false;
    player.input.left = false;
    while (!player.onGround) {
      player.velocity.x = 0;
      player.velocity.z = -landing;
      run(DT);
    }
    for (let tick = 0; tick < wait; tick++) {
      player.input.jump = early && tick === 0;
      // Jump down now would jump, so this press belongs to the last tick in the air.
      if (player.input.jump) player.oldJump = true;
      run(DT);
    }
    player.oldJump = false;
    player.input.jump = true;
    run(DT);
    expect(player.onGround).toBe(false);
    return player.horizontalSpeed;
  };
  player.input.forward = true;
  run(1);
  return { player, run, hop };
}

describe('SKZ_SETTINGS', () => {
  it('runs at 250 straight ahead', () => {
    expect(running().player.horizontalSpeed).toBeCloseTo(250, 1);
  });

  it('prestrafes to 276.5 with one key, turning at 90 degrees a second, and holds it', () => {
    const { run } = running();
    expect(run(0.3, 90)).toBeLessThan(270);
    const top = run(0.7, 90);
    expect(top).toBeGreaterThan(274);
    expect(top).toBeLessThanOrEqual(MAX);
    expect(run(3, 90)).toBeCloseTo(top, 0);
  });

  it('works sideways too', () => {
    const { player, run } = running();
    player.input.forward = false;
    player.input.right = true;
    run(1);
    expect(run(1, 90)).toBeGreaterThan(274);
  });

  it('gives half the bonus for half the turn, and no more for a faster one', () => {
    const slow = running();
    slow.run(2, 45);
    expect(slow.player.simpleKz.bonus).toBeCloseTo(26.54321 / 2, 0);
    const fast = running();
    expect(fast.run(2, 180)).toBeLessThanOrEqual(MAX);
  });

  it('gives nothing without a turn, or with keys that cancel out', () => {
    const { player, run } = running();
    player.input.back = true;
    run(0.1, 90);
    expect(player.simpleKz.bonus).toBe(0);
  });

  it('starts again when the turn changes direction', () => {
    const { player, run } = running();
    run(1, 90);
    run(DT, -90);
    expect(player.simpleKz.bonus).toBeLessThan(1);
  });

  it('forgives 3 ticks without a turn, then loses it with the turn rate', () => {
    const { player, run } = running();
    run(1, 90);
    const { bonus } = player.simpleKz;
    run(3 * DT);
    expect(player.simpleKz.bonus).toBeCloseTo(bonus, 0);
    run(0.5);
    expect(player.simpleKz.bonus).toBe(0);
  });

  it('flies without the bonus, which fades by 36 a second', () => {
    const { player, run } = running();
    run(1, 90);
    const { bonus } = player.simpleKz;
    player.input.jump = true;
    run(DT, 90);
    expect(player.maxSpeed).toBeCloseTo(250, 9);
    run(0.25);
    expect(bonus - player.simpleKz.bonus).toBeCloseTo(36.15 * 0.25, 0);
  });

  it('takes off from a perfect hop with 0.2 times the landing and 200', () => {
    expect(running().hop(300, 0)).toBeCloseTo(260, 3);
    expect(running().hop(300, 1)).toBeLessThan(251);
    expect(running().hop(400, 0)).toBeCloseTo(280, 3);
    expect(running().hop(240, 0)).toBeCloseTo(240, 3);
  });

  it('counts an early press for 2 ticks on the ground', () => {
    expect(running().hop(400, 2, true)).toBeCloseTo(280, 3);
    expect(running().hop(400, 4, true)).toBeLessThan(251);
    expect(running().hop(400, 2)).toBeLessThan(251);
  });

  it('forgets the bonus on respawn', () => {
    const { player, run } = running();
    run(1, 90);
    player.respawn();
    expect(player.simpleKz).toMatchObject({ bonus: 0, boost: 1, active: 1, landed: 1 });
  });
});

describe('VANILLA_SETTINGS', () => {
  it('has no prestrafe', () => {
    const { run } = running(VANILLA_SETTINGS);
    expect(run(1, 90)).toBeLessThan(250.1);
  });

  it('clamps a takeoff to 286 and pays for it with stamina', () => {
    const { player, hop } = running(VANILLA_SETTINGS);
    expect(hop(400, 0)).toBeLessThanOrEqual(286.001);
    expect(player.stamina).toBeGreaterThan(0);
  });
});
