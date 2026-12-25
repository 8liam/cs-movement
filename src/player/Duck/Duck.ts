/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
// Provenance (cstrike15_src@f82112a, game/shared/cstrike15/cs_gamemovement.cpp):
// CCSGameMovement::Duck / FinishDuck / FinishUnDuck / CanUnduck

import { set, vec3 } from '../../math/vec3.js';
import { categorizePosition } from '../CategorizePosition/CategorizePosition.js';
import { WATER_LEVEL } from '../CheckWater/CheckWater.config.js';
import { cropMaxSpeedForDuck } from '../CurrentMaxSpeed/CurrentMaxSpeed.js';
import type { MovementContext } from '../MovementContext.js';
import {
  AIR_DUCK_ORIGIN_SHIFT,
  CROUCH_STUCK_MAX_STEPS,
  DUCK_IN_SPEED_FACTOR,
  DUCK_SPAM_PENALTY,
  DUCK_SPEED_IDEAL,
  DUCK_SPEED_MIN_ENABLED,
  DUCK_SPEED_RECOVERY,
  DUCK_SPEED_RECOVERY_DISTANCE,
  DUCK_SPEED_RECOVERY_FAR,
  HULL_DUCK_HEIGHT,
  HULL_HALF_WIDTH,
  HULL_STAND_HEIGHT,
  TIME_BETWEEN_DUCKS,
  UNDUCK_FLAG_AMOUNT,
  UNDUCK_SPEED_MIN,
} from './Duck.config.js';

export const STAND_MINS = vec3(-HULL_HALF_WIDTH, 0, -HULL_HALF_WIDTH);
export const STAND_MAXS = vec3(HULL_HALF_WIDTH, HULL_STAND_HEIGHT, HULL_HALF_WIDTH);
export const DUCK_MINS = vec3(-HULL_HALF_WIDTH, 0, -HULL_HALF_WIDTH);
export const DUCK_MAXS = vec3(HULL_HALF_WIDTH, HULL_DUCK_HEIGHT, HULL_HALF_WIDTH);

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
 * position; off it the standing hull has to sweep clear over the 9 units an
 * airborne unduck drops the feet. A ladder counts as off the ground here,
 * although FinishUnDuck then leaves the feet of a climber where they are.
 */
function canUnduck(ctx: MovementContext): boolean {
  if (ctx.onGround) return ctx.world.isPositionFree(ctx.origin, STAND_MINS, STAND_MAXS);
  set(ctx.tmpA, ctx.origin.x, ctx.origin.y - AIR_DUCK_ORIGIN_SHIFT, ctx.origin.z);
  const tr = ctx.world.trace(ctx.origin, ctx.tmpA, STAND_MINS, STAND_MAXS, ctx.traceResult);
  return !tr.startSolid && tr.fraction === 1;
}

/** Valve's Approach(): move `value` toward `target` by at most `step`. */
function approach(target: number, value: number, step: number): number {
  const delta = target - value;
  if (delta > step) return value + step;
  if (delta < -step) return value - step;
  return target;
}

/** Anti duck-spam: ignore the key while the duck speed is spent or right after finishing a duck. */
function duckingEnabled(ctx: MovementContext): boolean {
  if (ctx.duckSpeed < DUCK_SPEED_MIN_ENABLED) return false;
  return ctx.duckFlag || ctx.time >= ctx.lastDuckTime + TIME_BETWEEN_DUCKS;
}

function finishDuck(ctx: MovementContext): void {
  // In the air the feet come up by half the hull-height delta. Not while at
  // least waist-deep in water (March 2019 CS:GO source, FinishDuck): a
  // swimmer ducks from the head down. FinishUnDuck has no such exception.
  if (isAirborne(ctx) && ctx.waterLevel < WATER_LEVEL.Waist) ctx.origin.y += AIR_DUCK_ORIGIN_SHIFT;
  ctx.ducked = true;
  ctx.ducking = false;
  ctx.duckFlag = true;
  ctx.duckFrac = 1;
  ctx.lastDuckTime = ctx.time;
  fixCrouchStuck(ctx);
  // "Recategorize position since ducking can change origin."
  categorizePosition(ctx);
}

function finishUnduck(ctx: MovementContext): void {
  if (isAirborne(ctx)) ctx.origin.y -= AIR_DUCK_ORIGIN_SHIFT;
  ctx.ducked = false;
  ctx.ducking = false;
  ctx.duckFlag = false;
  ctx.duckFrac = 0;
  // "Recategorize position since ducking can change origin." An airborne
  // unduck that drops the feet to within 2 units of the floor lands here.
  categorizePosition(ctx);
}

/**
 * The duck part of CheckParameters: every raw press or release of the key
 * costs duck speed, and the key is then ignored while ducking is disabled.
 * Runs at the very start of the tick, before the max speed is chosen.
 */
export function filterDuckKey(ctx: MovementContext): void {
  const raw = ctx.input.duck;
  if (raw !== ctx.rawDuckPrev) ctx.duckSpeed = Math.max(0, ctx.duckSpeed - DUCK_SPAM_PENALTY);
  ctx.rawDuckPrev = raw;
  ctx.duckHeld = raw && duckingEnabled(ctx);
}

/**
 * CCSGameMovement::Duck. Ducking is timed on the ground: the duck amount
 * ramps toward 1 at `duckSpeed * 0.8` per second and the hull only switches
 * to the ducked one when it arrives (or immediately if airborne); unducking
 * ramps back at `max(1.5, duckSpeed)` and the standing hull returns as soon as
 * it is allowed to start. The max-speed crop follows the amount (see
 * CurrentMaxSpeed). Mashing the key burns `duckSpeed`, which recovers over
 * time and gates the key off entirely when depleted. The last step crops
 * this tick's max speed by the duck amount (HandleDuckingSpeedCrop).
 */
export function updateDuck(ctx: MovementContext, dt: number): void {
  const held = ctx.duckHeld;
  // "Finish ducking immediately if duck time is over or not on ground": the
  // ground as Duck() found it, whatever a recategorize inside does to it.
  const touchingGround = ctx.onGround;

  ctx.duckSpeed = approach(DUCK_SPEED_IDEAL, ctx.duckSpeed, dt * DUCK_SPEED_RECOVERY);
  if (ctx.duckSpeed >= DUCK_SPEED_IDEAL) {
    ctx.fullDuckX = ctx.origin.x;
    ctx.fullDuckZ = ctx.origin.z;
  } else if (ctx.duckFrac <= 0 || ctx.duckFrac >= 1) {
    // Far from where full duck speed was last held: regain it faster.
    const dx = ctx.origin.x - ctx.fullDuckX;
    const dz = ctx.origin.z - ctx.fullDuckZ;
    if (dx * dx + dz * dz > DUCK_SPEED_RECOVERY_DISTANCE * DUCK_SPEED_RECOVERY_DISTANCE) {
      ctx.duckSpeed = approach(DUCK_SPEED_IDEAL, ctx.duckSpeed, dt * DUCK_SPEED_RECOVERY_FAR);
    }
  }

  if (!held && ctx.duckFrac > 0) ctx.ducking = true;
  else if (held && ctx.duckFrac < 1) ctx.ducking = true;

  if (held && ctx.ducking) {
    ctx.duckFrac = approach(1, ctx.duckFrac, dt * ctx.duckSpeed * DUCK_IN_SPEED_FACTOR);
    if (ctx.duckFrac >= 1 || !touchingGround) finishDuck(ctx);
  }

  if (!held && ctx.ducking) {
    if (canUnduck(ctx)) {
      ctx.duckFrac = approach(0, ctx.duckFrac, dt * Math.max(UNDUCK_SPEED_MIN, ctx.duckSpeed));
      ctx.ducked = false;
      if (ctx.duckFrac <= 0 || !touchingGround) finishUnduck(ctx);
      if (ctx.duckFrac <= UNDUCK_FLAG_AMOUNT) ctx.duckFlag = false;
    } else {
      // Something overhead: snap back to fully ducked and retry later.
      ctx.duckFrac = 1;
      ctx.ducked = true;
      ctx.ducking = false;
      ctx.duckFlag = true;
    }
  }

  cropMaxSpeedForDuck(ctx);
}
