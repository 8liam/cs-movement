/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
import type { MovementContext } from '../MovementContext.js';
import { DEG2RAD } from '../MovementContext.js';
import { cos, sin } from '../../math/elementary.js';
import {
  KZT_BOOST_AGAINST,
  KZT_BOOST_FADE,
  KZT_BOOST_FASTER_GAIN,
  KZT_BOOST_GAIN,
  KZT_BOOST_KEEPS,
  KZT_BOOST_MAX,
  KZT_BOOST_RECOIL,
  KZT_FASTER_FROM,
  KZT_MIN_SPEED,
  KZT_TURN_TIME,
} from './KztPrestrafe.config.js';
import type { KztPrestrafeState } from './KztPrestrafe.types.js';

export function createKztPrestrafe(): KztPrestrafeState {
  return { boost: 1, active: 1, turned: 0, still: 0, yaw: 0 };
}

/** Also for a teleport: without it the new view counts as a turn, and the boost comes along. */
export function resetKztPrestrafe(state: KztPrestrafeState, yaw: number): void {
  state.boost = 1;
  state.active = 1;
  state.turned = 0;
  state.still = 0;
  state.yaw = yaw;
}

/**
 * KZTimer's prestrafe: running in a turn with a strafe key raises the max
 * speed on the ground to about 276. The key of either side counts while both
 * are down, so W, A and D together gain from any turn and still run straight
 * (the "ourfather"). Runs once at the start of a tick, before the max speed is
 * set, and keeps following the yaw while the setting is off.
 */
export function updateKztPrestrafe(ctx: MovementContext, dt: number): void {
  const state = ctx.kztPrestrafe;
  const turn = ctx.yaw - state.yaw;
  state.yaw = ctx.yaw;
  state.still += dt;
  state.active = ctx.settings.kztPrestrafe === true && ctx.onGround ? boostOf(ctx, state, turn, dt) : 1;
}

function boostOf(ctx: MovementContext, state: KztPrestrafeState, turn: number, dt: number): number {
  const { left, right } = ctx.input;
  if (turn === 0) {
    if (state.still > KZT_BOOST_KEEPS) state.boost = 1;
    return state.boost;
  }
  if (!(left || right) || ctx.horizontalSpeed <= KZT_MIN_SPEED) {
    // Only for this tick: the boost is back as soon as the key is.
    state.turned = 0;
    return 1;
  }
  state.still = 0;
  // Running backwards, every turn counts.
  if ((turn > 0 ? left : right) || !isForward(ctx)) gain(state, dt);
  else state.boost = Math.max(1, state.boost - KZT_BOOST_AGAINST * dt);
  return state.boost;
}

function gain(state: KztPrestrafeState, dt: number): void {
  state.turned += dt;
  if (state.turned < KZT_TURN_TIME) {
    // KZTimer adds twice a tick and looks at the limit in between.
    const half = ((state.boost > KZT_FASTER_FROM ? KZT_BOOST_FASTER_GAIN : KZT_BOOST_GAIN) * dt) / 2;
    state.boost += half;
    if (state.boost > KZT_BOOST_MAX) state.boost -= KZT_BOOST_RECOIL;
    state.boost += half;
    return;
  }
  state.boost -= KZT_BOOST_FADE * dt;
  state.turned -= 2 * dt;
  if (state.boost >= 1) return;
  state.boost = 1;
  state.turned = 0;
}

/** Does the player move the way they look? */
function isForward({ velocity, yaw }: MovementContext): boolean {
  return -sin(yaw * DEG2RAD) * velocity.x - cos(yaw * DEG2RAD) * velocity.z > 0;
}

/** The boost is for the ground only: the tick of a jump already flies without it. */
export function dropKztBoost(ctx: MovementContext): void {
  const state = ctx.kztPrestrafe;
  ctx.maxSpeed /= state.active;
  state.active = 1;
}
