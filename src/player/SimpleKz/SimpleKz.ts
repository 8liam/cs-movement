/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
import { length2D } from '../../math/vec3.js';
import type { MovementContext } from '../MovementContext.js';
import {
  SKZ_BONUS_FADE,
  SKZ_BONUS_GAIN,
  SKZ_BONUS_MAX,
  SKZ_GRACE,
  SKZ_MIN_SPEED,
  SKZ_PERFECT_GROUND_TICKS,
  SKZ_PERFECT_PRESS,
  SKZ_TAKEOFF_BASE,
  SKZ_TAKEOFF_PART,
  SKZ_TURN_RATE,
  SKZ_TURN_RATE_FADE,
} from './SimpleKz.config.js';
import type { SimpleKzState } from './SimpleKz.types.js';

/** Half a tick at 128. Sums of ticks are not exact. */
const ROUNDING = 1 / 256;

export function createSimpleKz(): SimpleKzState {
  return {
    bonus: 0,
    boost: 1,
    active: 1,
    landed: 1,
    turnRate: 0,
    still: 0,
    isTurningLeft: false,
    wasOnGround: false,
    sinceJump: Number.POSITIVE_INFINITY,
    yaw: 0,
  };
}

/** Also for a teleport: without it the new view counts as a turn, and the bonus comes along. */
export function resetSimpleKz(state: SimpleKzState, yaw: number): void {
  Object.assign(state, createSimpleKz());
  state.yaw = yaw;
}

function drop(state: SimpleKzState): void {
  state.bonus = 0;
  state.boost = 1;
  state.turnRate = 0;
}

/**
 * SimpleKZ's prestrafe: running in a turn builds up a bonus of up to 26.5 u/s,
 * the more the closer the turn is to 90 degrees a second. The bonus fades in the
 * air and is gone after a jump, unless a perfect hop gives it back. Any one key
 * counts, or two that do not cancel out. Runs once at the start of a tick, before
 * the max speed is set, and keeps following the yaw while the setting is off.
 */
export function updateSimpleKz(ctx: MovementContext, dt: number): void {
  const { simpleKz: state, onGround } = ctx;
  const turn = ctx.yaw - state.yaw;
  state.yaw = ctx.yaw;
  if (onGround && !state.wasOnGround) state.landed = state.boost;
  state.wasOnGround = onGround;
  if (ctx.settings.simpleKz !== true) {
    drop(state);
    state.active = 1;
    return;
  }
  updateBonus(ctx, state, turn, dt);
  state.active = onGround ? state.boost : 1;
}

function updateBonus(ctx: MovementContext, state: SimpleKzState, turn: number, dt: number): void {
  const { runSpeed } = ctx.settings;
  const speed = ctx.horizontalSpeed;
  state.still += dt;
  if (speed < SKZ_MIN_SPEED) {
    drop(state);
    return;
  }
  const base = Math.min(runSpeed, speed / state.boost);
  if (!ctx.onGround) {
    state.bonus -= SKZ_BONUS_FADE * dt;
  } else if (turn !== 0 && isRunning(ctx)) {
    const isLeft = turn > 0;
    if (isLeft !== state.isTurningLeft) drop(state);
    state.isTurningLeft = isLeft;
    // A turn after a few still ticks counts for those as well.
    const since = state.still <= SKZ_GRACE + ROUNDING ? state.still : dt;
    const rate = Math.min(SKZ_TURN_RATE, Math.abs(turn) / since);
    state.turnRate = Math.max(rate, state.turnRate - SKZ_TURN_RATE_FADE * since);
    state.bonus += SKZ_BONUS_GAIN * (state.turnRate / SKZ_TURN_RATE) * (base / runSpeed) * since;
    state.still = 0;
  } else if (state.still > SKZ_GRACE + ROUNDING) {
    state.turnRate = Math.max(0, state.turnRate - SKZ_TURN_RATE_FADE * dt);
  }
  const most = SKZ_BONUS_MAX * (base / runSpeed) * (state.turnRate / SKZ_TURN_RATE);
  state.bonus = Math.max(0, Math.min(state.bonus, most));
  state.boost = 1 + state.bonus / base;
}

/** At least one pair of keys has to push somewhere. */
function isRunning({ input: { forward, back, left, right } }: MovementContext): boolean {
  return forward !== back || left !== right;
}

/** The boost is for the ground only: the tick of a jump already flies without it. */
export function dropSimpleKzBoost(ctx: MovementContext): void {
  const { simpleKz: state } = ctx;
  ctx.maxSpeed /= state.active;
  state.active = 1;
}

/** Call at the end of a tick, with the jump key that it had. */
export function noteJumpKey({ simpleKz: state, input }: MovementContext, dt: number): void {
  state.sinceJump = input.jump ? 0 : state.sinceJump + dt;
}

/**
 * A perfect hop takes off the way the player landed, with a fifth of the
 * landing speed and 200, times the prestrafe at the landing. Never faster than
 * the landing. Up to 250 it keeps all of it.
 */
export function applySimpleKzTakeoff(ctx: MovementContext, dt: number): void {
  const { simpleKz: state, landingVelocity: landing, velocity, groundTicksSinceLanding: ticks } = ctx;
  if (ctx.settings.simpleKz !== true) return;
  const isForgiven = ticks <= SKZ_PERFECT_GROUND_TICKS && state.sinceJump + dt <= SKZ_PERFECT_PRESS + ROUNDING;
  if (ticks > 0 && !isForgiven) return;
  const speed = length2D(landing);
  if (speed < SKZ_MIN_SPEED) return;
  const most = (SKZ_TAKEOFF_PART * speed + SKZ_TAKEOFF_BASE) * state.landed;
  const takeoff = speed > ctx.settings.runSpeed ? Math.min(speed, most) : speed;
  velocity.x = (landing.x * takeoff) / speed;
  velocity.z = (landing.z * takeoff) / speed;
  // Back to what it was before the moment on the ground.
  state.boost = state.landed;
  state.bonus = (state.boost - 1) * Math.min(ctx.settings.runSpeed, takeoff / state.boost);
}
