/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import { CSGO_BODY } from '../Body/Body.config.js';
import { WATER_LEVEL } from '../CheckWater/CheckWater.config.js';
import { cropMaxSpeedForDuck } from '../CurrentMaxSpeed/CurrentMaxSpeed.js';
import type { MovementContext } from '../MovementContext.js';
import {
  DUCK_IN_SPEED_FACTOR,
  DUCK_SPAM_PENALTY,
  DUCK_SPEED_IDEAL,
  DUCK_SPEED_MIN_ENABLED,
  DUCK_SPEED_RECOVERY,
  DUCK_SPEED_RECOVERY_DISTANCE,
  DUCK_SPEED_RECOVERY_FAR,
  TIME_BETWEEN_DUCKS,
  UNDUCK_FLAG_AMOUNT,
  UNDUCK_SPEED_MIN,
} from './Duck.config.js';
import { canUnduck, finishDuck, finishUnduck } from './DuckHull.js';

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
    // At least waist-deep in water the feet stay (March 2019 CS:GO source,
    // FinishDuck): a swimmer ducks from the head down. FinishUnDuck has no
    // such exception.
    if (ctx.duckFrac >= 1 || !touchingGround) finishDuck(ctx, CSGO_BODY, ctx.waterLevel >= WATER_LEVEL.Waist);
  }

  if (!held && ctx.ducking) {
    if (canUnduck(ctx, CSGO_BODY)) {
      ctx.duckFrac = approach(0, ctx.duckFrac, dt * Math.max(UNDUCK_SPEED_MIN, ctx.duckSpeed));
      ctx.ducked = false;
      if (ctx.duckFrac <= 0 || !touchingGround) finishUnduck(ctx, CSGO_BODY);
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
