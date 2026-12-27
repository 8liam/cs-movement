// The same inputs have to give the same run in every JavaScript engine, or a
// recorded run could not be checked anywhere else. These sums hold every tick
// of a run to the last bit. They were the same in V8, JavaScriptCore and
// SpiderMonkey. A change to the physics may change them: then run this file in
// a second engine (`bunx --bun vitest run Replay`) before writing down new ones.

import { describe, expect, it } from 'vitest';
import { vec3 } from '../math/vec3';
import { brushFromAABB, brushFromOrientedBox } from '../physics/Collision/Collision';
import { World } from '../physics/World/World';
import { DEFAULT_SETTINGS } from '../settings/Settings';
import { PlayerController } from './PlayerController';

const TICKS = 4000;

/** A floor with a surf ramp, a ladder and a pool. No Math.sin here: that would differ as well. */
function playground(): World {
  const world = new World();
  world.solids.push(brushFromAABB(vec3(-4096, -64, -4096), vec3(4096, 0, 4096)));
  world.solids.push(brushFromOrientedBox(vec3(300, 120, 0), vec3(200, 8, 1500), vec3(0.6, -0.8, 0), vec3(0.8, 0.6, 0), vec3(0, 0, 1)));
  world.ladders.push(brushFromAABB(vec3(-260, 0, -200), vec3(-250, 400, 200)));
  world.water.push(brushFromAABB(vec3(-4096, 0, 600), vec3(4096, 120, 4096)));
  return world;
}

interface Run {
  readonly sum: string;
  readonly touched: ReadonlySet<string>;
}

/** Runs, hops, climbs and swims by a fixed pattern of keys and turns. */
function play(rate: number): Run {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.airAccelerate = 100;
  const player = new PlayerController(playground(), settings, vec3(0, 4, 0));
  const starts = [vec3(-230, 40, 0), vec3(330, 200, 900), vec3(0, 60, 900), vec3(0, 4, 0)];
  const touched = new Set<string>();
  let sum = 0;
  for (let tick = 0; tick < TICKS; tick++) {
    if (tick % 1000 === 0) Object.assign(player.origin, starts[tick / 1000]);
    const beat = tick >> 4;
    player.yaw = 90 + ((tick * 0.7) % 80) - 40 + (tick >= 1000 ? tick * 0.31 : 0);
    player.pitch = 60 - (tick % 97);
    player.input.forward = tick < 1000 || beat % 5 !== 0;
    player.input.left = beat % 2 === 0;
    player.input.right = !player.input.left;
    player.input.jump = tick >= 1000 && beat % 3 !== 0;
    player.input.duck = beat % 11 === 0;
    player.tick(1 / rate);
    if (player.onLadder) touched.add('ladder');
    if (player.surfing) touched.add('ramp');
    if (player.waterLevel > 1) touched.add('water');
    if (player.onGround) touched.add('ground');
    const { origin, velocity } = player;
    sum = sum * 0.999 + origin.x + origin.y * 3 + origin.z * 5 + velocity.x * 7 + velocity.y * 11 + velocity.z * 13;
  }
  return { sum: String(sum), touched };
}

describe('a run from recorded inputs', () => {
  it.each([
    [64, '42701.184238930335'],
    [128, '1230381.2641474647'],
  ])('is the same to the last bit at %i ticks', (rate, expected) => {
    const { sum, touched } = play(rate);
    expect([...touched].sort()).toEqual(['ground', 'ladder', 'ramp', 'water']);
    expect(sum).toBe(expected);
  });
});
