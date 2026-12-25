// CGameMovement::CheckWater: three point probes up the middle of the hull
// (1 unit above the feet, half the hull height, the view offset) decide the
// water level, and each probe's sample is reused within a tick until it has
// moved more than a unit (GetWaterContentsForPointCached).

import { describe, expect, it } from 'vitest';
import { vec3 } from '../../math/vec3';
import { brushFromAABB } from '../../physics/Collision/Collision';
import { World } from '../../physics/World/World';
import { DEFAULT_SETTINGS } from '../../settings/Settings';
import { PlayerController } from '../PlayerController';
import { checkWater, resetWaterProbes, viewOffset } from './CheckWater';
import { VIEW_OFFSET_DUCK, VIEW_OFFSET_STAND, WATER_LEVEL } from './CheckWater.config';

/** Water fills everything below y = 0 inside a 1024 wide square. */
function poolWorld(): World {
  const world = new World();
  world.water.push(brushFromAABB(vec3(-512, -1024, -512), vec3(512, 0, 512)));
  return world;
}

function playerAt(y: number, x = 0): PlayerController {
  return new PlayerController(poolWorld(), structuredClone(DEFAULT_SETTINGS), vec3(x, y, 0));
}

function ducked(player: PlayerController): PlayerController {
  player.ducked = true;
  player.duckFlag = true;
  player.duckFrac = 1;
  return player;
}

function levelOf(player: PlayerController): number {
  checkWater(player);
  return player.waterLevel;
}

describe('checkWater probe heights', () => {
  it('uses the server view offsets 64 and 46', () => {
    expect(VIEW_OFFSET_STAND).toBe(64);
    expect(VIEW_OFFSET_DUCK).toBe(46);
  });

  // A probe exactly on the surface is dry: Source finds the BSP leaf first,
  // and a point on the plane that splits water from air lands in the air leaf.
  it('feet probe sits 1 unit above the feet, and the surface itself is dry', () => {
    expect(levelOf(playerAt(-1))).toBe(WATER_LEVEL.NotInWater);
    expect(levelOf(playerAt(-1.001))).toBe(WATER_LEVEL.Feet);
  });

  it('waist probe sits at half the standing hull (36)', () => {
    expect(levelOf(playerAt(-36))).toBe(WATER_LEVEL.Feet);
    expect(levelOf(playerAt(-36.001))).toBe(WATER_LEVEL.Waist);
  });

  it('eyes probe sits at the view offset (64)', () => {
    expect(levelOf(playerAt(-64))).toBe(WATER_LEVEL.Waist);
    expect(levelOf(playerAt(-64.001))).toBe(WATER_LEVEL.Eyes);
  });

  it('ducked: waist at half the ducked hull (27), eyes at 46', () => {
    expect(levelOf(ducked(playerAt(-27)))).toBe(WATER_LEVEL.Feet);
    expect(levelOf(ducked(playerAt(-27.001)))).toBe(WATER_LEVEL.Waist);
    expect(levelOf(ducked(playerAt(-46)))).toBe(WATER_LEVEL.Waist);
    expect(levelOf(ducked(playerAt(-46.001)))).toBe(WATER_LEVEL.Eyes);
  });

  it('a probe on the bottom face of the water is wet', () => {
    const world = new World();
    world.water.push(brushFromAABB(vec3(-512, 1, -512), vec3(512, 512, 512)));
    const player = new PlayerController(world, structuredClone(DEFAULT_SETTINGS), vec3(0, 0, 0));
    expect(levelOf(player)).toBe(WATER_LEVEL.Eyes); // feet probe at y = 1, on the bottom face
    player.origin.y = -0.001;
    resetWaterProbes(player);
    expect(levelOf(player)).toBe(WATER_LEVEL.NotInWater);
  });

  it('eases the eyes probe with the duck amount (SimpleSpline)', () => {
    const half = playerAt(-55.5);
    half.duckFrac = 0.5; // spline(0.5) = 0.5: 64 - 18 * 0.5 = 55
    expect(viewOffset(half)).toBe(55);
    expect(levelOf(half)).toBe(WATER_LEVEL.Eyes);

    const quarter = playerAt(-55.5);
    quarter.duckFrac = 0.25; // spline(0.25) = 0.15625: 64 - 18 * 0.15625 = 61.1875
    expect(viewOffset(quarter)).toBe(61.1875);
    expect(levelOf(quarter)).toBe(WATER_LEVEL.Waist);
  });

  it('returns true from waist-deep, where swimming starts', () => {
    expect(checkWater(playerAt(10))).toBe(false);
    expect(checkWater(playerAt(-20))).toBe(false);
    expect(checkWater(playerAt(-40))).toBe(true);
    expect(checkWater(playerAt(-100))).toBe(true);
  });

  it('only counts water the probes are actually inside', () => {
    expect(levelOf(playerAt(-100, 600))).toBe(WATER_LEVEL.NotInWater);
  });

  it('reports dry in a world with no water, whatever the level was', () => {
    const player = new PlayerController(new World(), structuredClone(DEFAULT_SETTINGS), vec3(0, -100, 0));
    player.waterLevel = WATER_LEVEL.Eyes;
    expect(checkWater(player)).toBe(false);
    expect(player.waterLevel).toBe(WATER_LEVEL.NotInWater);
  });
});

describe('checkWater per-tick sample reuse', () => {
  it('reuses a sample until its probe has moved more than 1 unit', () => {
    const player = playerAt(-36.5); // waist probe half a unit under the surface
    expect(checkWater(player)).toBe(true);

    player.origin.y = -35.5; // waist probe half a unit above the water, but not MORE than 1 from its sample
    expect(checkWater(player)).toBe(true);
    expect(player.waterLevel).toBe(WATER_LEVEL.Waist);

    player.origin.y = -35.499;
    expect(checkWater(player)).toBe(false);
    expect(player.waterLevel).toBe(WATER_LEVEL.Feet);
  });

  it('measures the move from where the probe was sampled, not from the last call', () => {
    const player = playerAt(-36.5);
    checkWater(player);
    player.origin.y = -35.9;
    checkWater(player); // 0.6 away: reused, the stored sample point does not move
    player.origin.y = -35.3; // 0.6 further, 1.2 from the sample: looked at again
    expect(checkWater(player)).toBe(false);
  });

  it('looks at the world again after the start-of-tick reset', () => {
    const player = playerAt(-36.5);
    checkWater(player);
    player.origin.y = -35.5;
    expect(checkWater(player)).toBe(true);
    resetWaterProbes(player);
    expect(checkWater(player)).toBe(false);
  });

  it('sideways moves count too', () => {
    const player = playerAt(-100, 511.5);
    expect(levelOf(player)).toBe(WATER_LEVEL.Eyes);
    player.origin.x = 512.4; // out of the pool, 0.9 from the samples
    expect(levelOf(player)).toBe(WATER_LEVEL.Eyes);
    player.origin.x = 512.6;
    expect(levelOf(player)).toBe(WATER_LEVEL.NotInWater);
  });
});
