import { describe, expect, it } from 'vitest';
import { vec3 } from '../../math/vec3';
import { brushFromAABB } from '../../physics/Collision/Collision';
import { World } from '../../physics/World/World';
import { DEFAULT_SETTINGS } from '../../settings/Settings';
import { CSGO_BODY, CSS_BODY } from '../Body/Body.config';
import { PlayerController } from '../PlayerController';

/** What Source calls 66 ticks. */
const DT_66 = 0.015;
const DT_100 = 0.01;
/** What a CS:S server ran at when Valve's page was measured. */
const DT_33 = 0.03;
const FLOOR = brushFromAABB(vec3(-999, -16, -999), vec3(999, 0, 999));

function cssPlayer(world: World, y = 1, z = 0): PlayerController {
  return new PlayerController(world, { ...structuredClone(DEFAULT_SETTINGS), game: 'css', autobhop: false }, vec3(0, y, z));
}

function standing(dt: number, ...more: World['solids']): PlayerController {
  const world = new World();
  world.solids.push(FLOOR, ...more);
  const player = cssPlayer(world);
  for (let i = 0; i < 40; i++) player.tick(dt);
  expect(player.onGround).toBe(true);
  return player;
}

/** How many ticks until `done`, at most 200. */
function ticksUntil(player: PlayerController, dt: number, done: () => boolean): number {
  for (let tick = 1; tick <= 200; tick++) {
    player.tick(dt);
    if (done()) return tick;
  }
  throw new Error('It never happened');
}

describe('the body of CS:S', () => {
  it('is 62 and 45 units tall, and 32 wide', () => {
    const player = standing(DT_66);
    expect(player.maxs).toEqual(vec3(16, 62, 16));
    expect(player.mins).toEqual(vec3(-16, 0, -16));
    expect(player.currEye).toBe(64);
    player.input.duck = true;
    for (let i = 0; i < 40; i++) player.tick(DT_66);
    expect(player.maxs).toEqual(vec3(16, 45, 16));
    expect(player.currEye).toBe(47);
  });

  it('leaves CS:GO as it was', () => {
    const player = new PlayerController(new World(), structuredClone(DEFAULT_SETTINGS), vec3());
    expect(player.maxs).toBe(CSGO_BODY.standMaxs);
    expect(CSGO_BODY).toMatchObject({ standHeight: 72, duckHeight: 54, airDuckShift: 9 });
  });

  it('moves the feet by half the difference in the air', () => {
    const player = cssPlayer(new World(), 500);
    player.input.duck = true;
    player.tick(DT_66);
    const fallen = player.origin.y;
    expect(player.ducked).toBe(true);
    const other = cssPlayer(new World(), 500);
    other.tick(DT_66);
    expect(fallen - other.origin.y).toBeCloseTo(CSS_BODY.airDuckShift, 9);
    expect(CSS_BODY.airDuckShift).toBe(8.5);
  });
});

describe('the duck of CS:S', () => {
  it('takes 0.4 seconds down and 0.2 seconds up', () => {
    for (const [dt, down, up] of [[DT_66, 27, 14], [DT_100, 40, 20]] as const) {
      const player = standing(dt);
      player.input.duck = true;
      // The tick of the press starts the timer, so it is one more.
      expect(ticksUntil(player, dt, () => player.ducked)).toBe(down + 1);
      player.input.duck = false;
      expect(ticksUntil(player, dt, () => !player.ducked)).toBe(up + 1);
    }
  });

  it('has no penalty for pressing the key often', () => {
    const player = standing(DT_66);
    for (let i = 0; i < 40; i++) {
      player.input.duck = i % 2 === 0;
      player.tick(DT_66);
    }
    for (let i = 0; i < 20; i++) player.tick(DT_66);
    expect(player.duckFrac).toBe(0);
    player.input.duck = true;
    expect(ticksUntil(player, DT_66, () => player.ducked)).toBe(28);
  });

  it('goes back from where it got to when the key is released early', () => {
    const player = standing(DT_66);
    player.input.duck = true;
    for (let i = 0; i < 15; i++) player.tick(DT_66);
    const reached = player.duckFrac;
    expect(reached).toBeGreaterThan(0.4);
    player.input.duck = false;
    player.tick(DT_66);
    // The timer runs before the key is looked at, so the duck gets one tick further.
    expect(player.duckFrac).toBeCloseTo(reached + DT_66 / 0.4, 9);
    player.tick(DT_66);
    expect(player.duckFrac).toBeCloseTo(reached + DT_66 / 0.4 - DT_66 / 0.2, 9);
    expect(player.ducked).toBe(false);
  });

  it('keeps the ducked hull and its speed until the player stands', () => {
    const player = standing(DT_66);
    Object.assign(player.input, { duck: true, forward: true });
    for (let i = 0; i < 120; i++) player.tick(DT_66);
    expect(player.horizontalSpeed).toBeCloseTo(85, 3);
    player.input.duck = false;
    for (let i = 0; i < 10; i++) player.tick(DT_66);
    expect(player.ducked).toBe(true);
    expect(player.horizontalSpeed).toBeCloseTo(85, 3);
  });

  it('does not jump while standing up', () => {
    const player = standing(DT_66);
    player.input.duck = true;
    for (let i = 0; i < 40; i++) player.tick(DT_66);
    player.input.duck = false;
    for (let i = 0; i < 3; i++) player.tick(DT_66);
    player.input.jump = true;
    player.tick(DT_66);
    expect(player.onGround).toBe(true);
  });

  it('ducks again at once when the key comes back', () => {
    const player = standing(DT_66);
    player.input.duck = true;
    for (let i = 0; i < 40; i++) player.tick(DT_66);
    player.input.duck = false;
    for (let i = 0; i < 5; i++) player.tick(DT_66);
    player.input.duck = true;
    player.tick(DT_66);
    expect(player).toMatchObject({ ducked: true, ducking: false, duckFrac: 1 });
  });

  it('stays down under a ceiling of 62 and stands under one of 63', () => {
    for (const [height, stands] of [[62, false], [63, true]] as const) {
      const ceiling = brushFromAABB(vec3(-999, height, -999), vec3(999, height + 16, -64));
      const player = standing(DT_66, ceiling);
      Object.assign(player.input, { duck: true });
      for (let i = 0; i < 40; i++) player.tick(DT_66);
      player.input.forward = true;
      for (let i = 0; i < 120; i++) player.tick(DT_66);
      expect(player.origin.z).toBeLessThan(-80);
      Object.assign(player.input, { duck: false, forward: false });
      for (let i = 0; i < 60; i++) player.tick(DT_66);
      expect(player.ducked).toBe(!stands);
    }
  });
});

describe('how high CS:S jumps', () => {
  type Keys = (ticksSinceClose: number) => { jump: boolean; duck: boolean };

  function reaches(height: number, keys: Keys): boolean {
    const world = new World();
    world.solids.push(FLOOR, brushFromAABB(vec3(-999, 0, -999), vec3(999, height, -100)));
    return [-44, -34, -24, -14].some((from) => {
      const player = cssPlayer(world, 1, 100);
      for (let i = 0; i < 30; i++) player.tick(DT_33);
      player.input.forward = true;
      let close = 0;
      for (let i = 0; i < 200; i++) {
        if (player.origin.z < from) close++;
        Object.assign(player.input, keys(close));
        player.tick(DT_33);
        if (player.onGround && player.origin.y > height - 1) return true;
      }
      return false;
    });
  }

  function highest(keys: Keys): number {
    for (let height = 79; height > 18; height--) if (reaches(height, keys)) return height;
    return 18;
  }

  it("matches the table on Valve's page", () => {
    expect(highest((t) => ({ jump: t === 1, duck: false }))).toBe(52);
    expect(highest((t) => ({ jump: t === 1, duck: t > 6 }))).toBe(61);
    expect(highest((t) => ({ jump: t === 2, duck: t >= 1 }))).toBe(65);
  });
});
