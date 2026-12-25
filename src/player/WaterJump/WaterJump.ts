/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
// Provenance (cstrike15_src@f82112a, game/shared/gamemovement.cpp; unchanged in
// the March 2019 CS:GO source): CGameMovement::CheckWaterJump / WaterJump.

import { STANDABLE_NORMAL } from '../../constants.js';
import { copy, scale, set, vec3 } from '../../math/vec3.js';
import { viewOffset } from '../CheckWater/CheckWater.js';
import { WATER_LEVEL } from '../CheckWater/CheckWater.config.js';
import { DEG2RAD, type MovementContext } from '../MovementContext.js';
import {
  WATERJUMP_MS_PER_SECOND,
  WATERJUMP_DURATION_MS,
  WATERJUMP_HEIGHT,
  WATERJUMP_LANDING_PROBE_DEPTH,
  WATERJUMP_MAX_SINK_SPEED,
  WATERJUMP_MAX_TIME_MS,
  WATERJUMP_PROBE_DISTANCE,
  WATERJUMP_PUSH_SPEED,
  WATERJUMP_UP_VELOCITY,
} from './WaterJump.config.js';

// Scratch, reused every call (checkWaterJump is not re-entrant).
const probeStart = vec3();
const probeEnd = vec3();

/**
 * Run while exactly waist-deep: is the player nudging a ledge they can hop out
 * onto? Three hull sweeps along the view yaw decide it. The first starts half
 * a hull above the feet and must hit a wall within 24 units. The second starts
 * 8 units above the eyes and must be clear, so the wall ends below there. The
 * third drops from the end of the second and must land on walkable ground.
 * If all hold, the player is thrown up at 256 and the two second water jump
 * (see waterJump) takes over from the next tick.
 *
 * All three sweep the player hull from those points, as the C++ does, although
 * its comments talk about lines at waist and eye height.
 */
export function checkWaterJump(ctx: MovementContext): void {
  if (ctx.waterJumpTime !== 0) return;
  // "Don't hop out if we just jumped in."
  if (ctx.velocity.y < -WATERJUMP_MAX_SINK_SPEED) return;

  const { origin, mins, maxs, velocity } = ctx;
  const yawRad = ctx.yaw * DEG2RAD;
  const forwardX = -Math.sin(yawRad);
  const forwardZ = -Math.cos(yawRad);
  // Backing into the water (off steps, say): do not pop forward.
  if (velocity.x * forwardX + velocity.z * forwardZ < 0) return;

  set(
    probeStart,
    origin.x + (mins.x + maxs.x) * 0.5,
    origin.y + (mins.y + maxs.y) * 0.5,
    origin.z + (mins.z + maxs.z) * 0.5,
  );
  set(
    probeEnd,
    probeStart.x + forwardX * WATERJUMP_PROBE_DISTANCE,
    probeStart.y,
    probeStart.z + forwardZ * WATERJUMP_PROBE_DISTANCE,
  );
  const wall = ctx.world.trace(probeStart, probeEnd, mins, maxs, ctx.traceResult);
  if (wall.fraction === 1) return;

  // Stored as soon as a wall is found, whether or not the jump goes ahead. A
  // trace that never leaves solid stops at fraction 0 with no plane: no push.
  if (wall.normal === null) set(ctx.waterJumpVel, 0, 0, 0);
  else scale(ctx.waterJumpVel, wall.normal, WATERJUMP_PUSH_SPEED);

  probeStart.y = origin.y + viewOffset(ctx) + WATERJUMP_HEIGHT;
  set(
    probeEnd,
    probeStart.x + forwardX * WATERJUMP_PROBE_DISTANCE,
    probeStart.y,
    probeStart.z + forwardZ * WATERJUMP_PROBE_DISTANCE,
  );
  const above = ctx.world.trace(probeStart, probeEnd, mins, maxs, ctx.traceResult);
  if (above.fraction < 1) return;

  copy(probeStart, probeEnd);
  probeEnd.y -= WATERJUMP_LANDING_PROBE_DEPTH;
  const landing = ctx.world.trace(probeStart, probeEnd, mins, maxs, ctx.traceResult);
  if (landing.fraction === 1 || landing.normal === null) return;
  if (landing.normal.y < STANDABLE_NORMAL) return;

  ctx.velocity.y = WATERJUMP_UP_VELOCITY;
  ctx.waterJumpTime = WATERJUMP_DURATION_MS;
}

/**
 * One tick of a water jump in progress (the caller checks waterJumpTime is not
 * 0). Counts the timer down, ends the jump once it runs out or the feet have
 * left the water, and holds the horizontal velocity at the stored push into
 * the wall. The caller then moves with tryPlayerMove alone: no swim or air
 * control, no friction, and only the first half of gravity once the waist is
 * out of the water.
 */
export function waterJump(ctx: MovementContext, dt: number): void {
  if (ctx.waterJumpTime > WATERJUMP_MAX_TIME_MS) ctx.waterJumpTime = WATERJUMP_MAX_TIME_MS;
  ctx.waterJumpTime -= WATERJUMP_MS_PER_SECOND * dt;
  if (ctx.waterJumpTime <= 0 || ctx.waterLevel === WATER_LEVEL.NotInWater) ctx.waterJumpTime = 0;
  ctx.velocity.x = ctx.waterJumpVel.x;
  ctx.velocity.z = ctx.waterJumpVel.z;
}
