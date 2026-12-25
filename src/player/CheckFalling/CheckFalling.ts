/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
// Provenance (cstrike15_src@f82112a, game/shared/gamemovement.cpp and
// cs_gamemovement.cpp): CGameMovement::CheckFalling + CCSGameMovement::OnLand.

import { addStamina } from '../../physics/Stamina/Stamina.js';
import type { MovementContext } from '../MovementContext.js';
import { LAND_PUNCH_MAX, LAND_PUNCH_MIN_FALL_SPEED, LAND_PUNCH_PER_FALL_SPEED } from './CheckFalling.config.js';

/**
 * Landing effects, run at the end of a walk/air tick. FullWalkMove never
 * calls this on a swimming tick, so touching the bottom of a pool costs no
 * stamina and leaves the fall speed alone.
 */
export function checkFalling(ctx: MovementContext): void {
  if (!ctx.onGround || ctx.fallVelocity <= 0) return;

  // OnLand: landing cost scales with how fast the player was falling.
  if (ctx.settings.stamina.enabled) {
    const { landCost, max } = ctx.settings.stamina;
    ctx.stamina = addStamina(ctx.stamina, landCost * ctx.fallVelocity, max);
  }
  if (ctx.settings.viewPunch && ctx.fallVelocity > LAND_PUNCH_MIN_FALL_SPEED) {
    ctx.landPunch = Math.min((ctx.fallVelocity - LAND_PUNCH_MIN_FALL_SPEED) * LAND_PUNCH_PER_FALL_SPEED, LAND_PUNCH_MAX);
  }
  // "Clear the fall velocity so the impact doesn't happen again."
  ctx.fallVelocity = 0;
}
