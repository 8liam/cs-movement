/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
// The change between the standing and the ducked hull, the same for every game
// but for the sizes.

import { set } from '../../math/vec3.js';
import type { PlayerBody } from '../Body/Body.types.js';
import { categorizePosition } from '../CategorizePosition/CategorizePosition.js';
import type { MovementContext } from '../MovementContext.js';
import { CROUCH_STUCK_MAX_STEPS } from './Duck.config.js';

/** Airborne = no ground and not gripping a ladder (the only states where duck moves the feet). */
function isAirborne(ctx: MovementContext): boolean {
  return !ctx.onGround && !ctx.onLadder;
}

/** FixPlayerCrouchStuck(upward): if the new hull is embedded, nudge up 1u at a time (max 36) until free. */
function fixCrouchStuck(ctx: MovementContext): void {
  if (ctx.world.isPositionFree(ctx.origin, ctx.mins, ctx.maxs)) return;
  const startY = ctx.origin.y;
  for (let i = 0; i < CROUCH_STUCK_MAX_STEPS; i++) {
    ctx.origin.y += 1;
    if (ctx.world.isPositionFree(ctx.origin, ctx.mins, ctx.maxs)) return;
  }
  ctx.origin.y = startY; // failed: leave the player where they were
}

/**
 * CanUnduck: the standing hull must fit. On the ground that is the current
 * position; off it the standing hull has to sweep clear over the distance an
 * airborne unduck drops the feet (9 units in CS:GO). A ladder counts as off the ground here,
 * although FinishUnDuck then leaves the feet of a climber where they are.
 */
export function canUnduck(ctx: MovementContext, { mins, standMaxs, airDuckShift }: PlayerBody): boolean {
  if (ctx.onGround) return ctx.world.isPositionFree(ctx.origin, mins, standMaxs);
  set(ctx.tmpA, ctx.origin.x, ctx.origin.y - airDuckShift, ctx.origin.z);
  const tr = ctx.world.trace(ctx.origin, ctx.tmpA, mins, standMaxs, ctx.traceResult);
  return !tr.startSolid && tr.fraction === 1;
}

/** In the air the feet come up by half the hull-height delta, unless `feetStay`. */
export function finishDuck(ctx: MovementContext, { airDuckShift }: PlayerBody, feetStay = false): void {
  if (isAirborne(ctx) && !feetStay) ctx.origin.y += airDuckShift;
  ctx.ducked = true;
  ctx.ducking = false;
  ctx.duckFlag = true;
  ctx.duckFrac = 1;
  ctx.lastDuckTime = ctx.time;
  fixCrouchStuck(ctx);
  // "Recategorize position since ducking can change origin."
  categorizePosition(ctx);
}

export function finishUnduck(ctx: MovementContext, { airDuckShift }: PlayerBody): void {
  if (isAirborne(ctx)) ctx.origin.y -= airDuckShift;
  ctx.ducked = false;
  ctx.ducking = false;
  ctx.duckFlag = false;
  ctx.duckFrac = 0;
  // "Recategorize position since ducking can change origin." An airborne
  // unduck that drops the feet to within 2 units of the floor lands here.
  categorizePosition(ctx);
}
