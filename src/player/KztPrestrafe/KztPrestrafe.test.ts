import { describe, expect, it } from 'vitest';
import { vec3 } from '../../math/vec3';
import { brushFromAABB } from '../../physics/Collision/Collision';
import { World } from '../../physics/World/World';
import { DEFAULT_SETTINGS, KZT_SETTINGS } from '../../settings/Settings';
import type { Settings } from '../../settings/Settings';
import { PlayerController } from '../PlayerController';

const TICKS = 128;
const DT = 1 / TICKS;
/** Degrees per second that a hand can hold. */
const TURN = 80;

function running(settings: Settings = KZT_SETTINGS) {
  const world = new World();
  world.solids.push(brushFromAABB(vec3(-8192, -64, -8192), vec3(8192, 0, 8192)));
  const player = new PlayerController(world, structuredClone(settings), vec3(0, 0.1, 0));
  const run = (seconds: number, turn = 0): number => {
    let top = 0;
    for (let tick = 0; tick < Math.round(seconds * TICKS); tick++) {
      player.yaw += turn * DT;
      player.tick(DT);
      top = Math.max(top, player.horizontalSpeed);
    }
    return top;
  };
  player.input.forward = true;
  run(1);
  return { player, run };
}

/** W and A push between the two, so the view swings the other way to keep the direction. */
function lean({ player, run }: ReturnType<typeof running>): void {
  player.input.left = true;
  player.yaw -= 45;
  run(0.1, TURN);
}

describe('KZT_SETTINGS', () => {
  it('runs at 250 straight ahead', () => {
    expect(running().player.horizontalSpeed).toBeCloseTo(250, 1);
  });

  it('prestrafes to 276 with W and the strafe key of the turn', () => {
    const it = running();
    lean(it);
    const top = it.run(0.4, TURN);
    expect(top).toBeGreaterThan(275);
    expect(top).toBeLessThan(276.5);
  });

  it('prestrafes to 276 with W, A and D, in a straight line, turning either way', () => {
    const { player, run } = running();
    player.input.left = true;
    player.input.right = true;
    let top = 0;
    for (let swing = 0; swing < 4; swing++) top = Math.max(top, run(0.125, swing % 2 === 0 ? TURN : -TURN));
    expect(top).toBeGreaterThan(275);
    expect(top).toBeLessThan(276.5);
    expect(Math.abs(player.velocity.x)).toBeLessThan(player.horizontalSpeed * 0.2);
  });

  it('gives nothing for a turn against the key', () => {
    const { player, run } = running();
    player.input.right = true;
    expect(run(0.4, TURN)).toBeLessThan(250.1);
  });

  it('is over 0.2 seconds after the turn', () => {
    const it = running();
    lean(it);
    it.run(0.4, TURN);
    it.run(0.15);
    expect(it.player.horizontalSpeed).toBeGreaterThan(265);
    it.run(0.2);
    expect(it.player.horizontalSpeed).toBeCloseTo(250, 0);
  });

  it('uses up the boost of a turn that goes on, then builds it again', () => {
    const it = running();
    lean(it);
    it.run(0.5, TURN);
    let low = Infinity;
    for (let part = 0; part < 60 && low > 252; part++) low = Math.min(low, it.run(0.05, TURN));
    expect(low).toBeLessThan(252);
    expect(it.run(1, TURN)).toBeGreaterThan(270);
  });

  it('starts with sv_accelerate 6.5 and stops with sv_friction 5', () => {
    const { player, run } = running();
    player.input.forward = false;
    run(DT * 10);
    expect(player.horizontalSpeed).toBeCloseTo(250 * (1 - 5 * DT) ** 10, 6);
    run(1.5);
    expect(player.horizontalSpeed).toBe(0);
    player.input.forward = true;
    run(DT);
    expect(player.horizontalSpeed).toBeCloseTo(6.5 * 250 * DT, 6);
  });

  it('cuts a jump to 380 and leaves slower ones alone', () => {
    for (const [speed, takeoff] of [[600, 380], [350, 350]] as const) {
      const { player, run } = running();
      player.velocity.z = -speed;
      player.input.jump = true;
      run(DT);
      expect(player.onGround).toBe(false);
      expect(player.horizontalSpeed).toBeCloseTo(takeoff, 6);
    }
  });

  it('flies without the boost, from the tick of the jump on', () => {
    const it = running();
    lean(it);
    it.run(0.4, TURN);
    it.player.input.jump = true;
    it.run(DT, TURN);
    expect(it.player.onGround).toBe(false);
    expect(it.player.maxSpeed).toBeCloseTo(250, 9);
  });

  it('forgets the boost on respawn', () => {
    const it = running();
    lean(it);
    it.run(0.4, TURN);
    it.player.respawn();
    expect(it.player.kztPrestrafe).toMatchObject({ boost: 1, active: 1, turned: 0 });
  });

  it('leaves the default settings alone', () => {
    const { player, run } = running(DEFAULT_SETTINGS);
    player.input.left = true;
    player.input.right = true;
    expect(run(0.5, TURN)).toBeLessThan(250.1);
    expect(DEFAULT_SETTINGS.stamina).not.toBe(KZT_SETTINGS.stamina);
  });
});
