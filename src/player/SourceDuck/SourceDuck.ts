/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
// The duck of Source before CS:GO, for settings.game 'css'. Ported from
// CGameMovement::Duck and HandleDuckingSpeedCrop in Valve's public Source SDK
// 2013 (game/shared/gamemovement.cpp), without the duck jump of Half-Life 2.
// It has one timer and no limit on how fast the key can be pressed.

import { bodyOf } from '../Body/Body.js';
import { canUnduck, finishDuck, finishUnduck } from '../Duck/DuckHull.js';
import type { MovementContext } from '../MovementContext.js';
import { DUCK_TIMER_MS, MS_PER_SECOND, TIME_TO_DUCK_MS, TIME_TO_UNDUCK_MS } from './SourceDuck.config.js';

/** The key goes straight through. The last one is kept to find presses and releases. */
export function readDuckKey(ctx: MovementContext): void {
  ctx.rawDuckPrev = ctx.duckHeld;
  ctx.duckHeld = ctx.input.duck;
}

/** Key down: the ducked hull comes after 0.4 seconds, or at once in the air. */
function duck(ctx: MovementContext, inAir: boolean): void {
  if (!ctx.rawDuckPrev && !ctx.duckFlag) {
    ctx.duckTimer = 0;
    ctx.ducking = true;
  }
  if (!ctx.ducking) return;
  if (ctx.duckFlag) {
    // Pressed again while standing up. The hull is still the ducked one. The
    // SDK leaves the eyes halfway here until the key is released.
    ctx.ducking = false;
    ctx.duckFrac = 1;
  } else if (inAir || ctx.duckTimer >= TIME_TO_DUCK_MS) {
    finishDuck(ctx, bodyOf(ctx.settings));
  } else {
    ctx.duckFrac = ctx.duckTimer / TIME_TO_DUCK_MS;
  }
}

/** Key up: the standing hull comes after 0.2 seconds, or at once in the air. */
function unduck(ctx: MovementContext, inAir: boolean): void {
  if (ctx.rawDuckPrev) {
    if (ctx.duckFlag) ctx.duckTimer = 0;
    // Released before the duck was done: go back from where it got to.
    else if (ctx.ducking) ctx.duckTimer = TIME_TO_UNDUCK_MS * (1 - ctx.duckTimer / TIME_TO_DUCK_MS);
  }
  if (!canUnduck(ctx, bodyOf(ctx.settings))) {
    // Something overhead. Start again once the player is out from under it.
    ctx.duckTimer = 0;
    ctx.duckFrac = 1;
    ctx.ducked = true;
    ctx.ducking = false;
    ctx.duckFlag = true;
  } else if (inAir || ctx.duckTimer >= TIME_TO_UNDUCK_MS) {
    finishUnduck(ctx, bodyOf(ctx.settings));
  } else {
    ctx.duckFrac = 1 - ctx.duckTimer / TIME_TO_UNDUCK_MS;
    ctx.ducking = true;
  }
}

/**
 * One tick of ducking. The speed is cropped in full from the moment the hull
 * is ducked until it stands again, and only on the ground.
 *
 * The SDK asks for more than 0.4 seconds, but compares a 32-bit number with a
 * 64-bit one, and 0.4 is a little more as the first. So the tick that lands on
 * 0.4 exactly, as at 100 ticks, already counts. Hence >= in milliseconds.
 */
export function updateSourceDuck(ctx: MovementContext, dt: number): void {
  const inAir = !ctx.onGround;
  ctx.duckTimer = Math.min(DUCK_TIMER_MS, ctx.duckTimer + dt * MS_PER_SECOND);
  if (ctx.duckFlag && !inAir) ctx.maxSpeed *= ctx.settings.crouchSpeed / ctx.settings.runSpeed;

  if (ctx.duckHeld) duck(ctx, inAir);
  else if (ctx.ducking || ctx.duckFlag) unduck(ctx, inAir);
}
