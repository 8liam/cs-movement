/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import { vec3 } from '../../math/vec3.js';
import { VIEW_OFFSET_DUCK, VIEW_OFFSET_STAND } from '../CheckWater/CheckWater.config.js';
import { EYE_DUCK, EYE_STAND, HULL_DUCK_HEIGHT, HULL_HALF_WIDTH, HULL_STAND_HEIGHT } from '../Duck/Duck.config.js';
import type { PlayerBody } from './Body.types.js';

/** The games a player can be from. */
export const GAMES = ['csgo', 'css'] as const;

interface Measures {
  readonly standHeight: number;
  readonly duckHeight: number;
  readonly eyeStand: number;
  readonly eyeDuck: number;
  readonly viewStand: number;
  readonly viewDuck: number;
}

function body(measures: Measures): PlayerBody {
  const { standHeight, duckHeight } = measures;
  return {
    ...measures,
    airDuckShift: (standHeight - duckHeight) / 2,
    mins: vec3(-HULL_HALF_WIDTH, 0, -HULL_HALF_WIDTH),
    standMaxs: vec3(HULL_HALF_WIDTH, standHeight, HULL_HALF_WIDTH),
    duckMaxs: vec3(HULL_HALF_WIDTH, duckHeight, HULL_HALF_WIDTH),
  };
}

export const CSGO_BODY: PlayerBody = body({
  standHeight: HULL_STAND_HEIGHT,
  duckHeight: HULL_DUCK_HEIGHT,
  eyeStand: EYE_STAND,
  eyeDuck: EYE_DUCK,
  viewStand: VIEW_OFFSET_STAND,
  viewDuck: VIEW_OFFSET_DUCK,
});

/**
 * Counter-Strike: Source. The heights are on Valve's "Dimensions (Half-Life 2
 * and Counter-Strike: Source)" page, which also gives the standing eyes. The
 * eyes of a standing player are 2 units above the hull: that is how the game
 * is. No page or open source was found for the ducked eyes, so 47 is unproven.
 */
export const CSS_BODY: PlayerBody = body({
  standHeight: 62,
  duckHeight: 45,
  eyeStand: 64,
  eyeDuck: 47,
  viewStand: 64,
  viewDuck: 47,
});
