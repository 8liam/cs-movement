/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
// Provenance (cstrike15_src@f82112a, game/shared/gamemovement.cpp; unchanged in
// the March 2019 CS:GO source for sv_water_swim_mode 0): CGameMovement::WaterMove.
// The move keys arrive the way CheckParameters and HandleDuckingSpeedCrop leave
// them: a (forward, side) vector whose length is the current max speed.

import { PLAYER_MAX_SPEED } from '../../constants.js';
import { addScaled, copy, length, scale, set, vec3 } from '../../math/vec3.js';
import { ACCELERATE } from '../../physics/Accelerate/Accelerate.config.js';
import { FRICTION } from '../../physics/Friction/Friction.config.js';
import { DEG2RAD, type MovementContext } from '../MovementContext.js';
import { stepMove } from '../StepMove/StepMove.js';
import { tryPlayerMove } from '../TryPlayerMove/TryPlayerMove.js';
import {
  WATER_MIN_SPEED,
  WATER_MOVE_SPEED_MULTIPLIER,
  WATER_SINK_SPEED,
  WATER_STEP_PROBE_HEIGHT,
  WATER_UPWARD_EXAGGERATION,
} from './WaterMove.config.js';

// Scratch, reused every call (waterMove is not re-entrant).
const stepProbeStart = vec3();

/**
 * One tick of swimming. The wish velocity is the full 3D view direction, so
 * looking up or down steers the swim. Holding jump adds 260 of upward wish,
 * no input at all sinks at 60, and swimming forward while looking up gets
 * extra lift. The wish speed is capped at max speed and cut to 80%; friction
 * and acceleration then act on the whole 3D velocity, both scaled by the
 * surface friction CategorizePosition left behind (0.25 while rising with
 * nothing underfoot). There is no gravity here: the caller skips it while
 * the waist is under water.
 */
export function waterMove(ctx: MovementContext, dt: number): void {
  const yawRad = ctx.yaw * DEG2RAD;
  const pitchRad = ctx.pitch * DEG2RAD;
  const cosPitch = Math.cos(pitchRad);
  const forwardX = -Math.sin(yawRad) * cosPitch;
  const forwardY = Math.sin(pitchRad);
  const forwardZ = -Math.cos(yawRad) * cosPitch;
  const rightX = Math.cos(yawRad);
  const rightZ = -Math.sin(yawRad);

  const maxSpeed = ctx.maxSpeed;
  const keyForward = (ctx.input.forward ? 1 : 0) - (ctx.input.back ? 1 : 0);
  const keySide = (ctx.input.right ? 1 : 0) - (ctx.input.left ? 1 : 0);
  const keyLength = Math.sqrt(keyForward * keyForward + keySide * keySide);
  const moveScale = keyLength > 0 ? maxSpeed / keyLength : 0;
  const forwardMove = keyForward * moveScale;
  const sideMove = keySide * moveScale;

  const wishX = forwardX * forwardMove + rightX * sideMove;
  let wishY = forwardY * forwardMove;
  const wishZ = forwardZ * forwardMove + rightZ * sideMove;
  if (ctx.input.jump) {
    wishY += PLAYER_MAX_SPEED;
  } else if (forwardMove === 0 && sideMove === 0) {
    wishY -= WATER_SINK_SPEED;
  } else {
    const lift = forwardMove * forwardY * WATER_UPWARD_EXAGGERATION;
    wishY += Math.min(Math.max(lift, 0), PLAYER_MAX_SPEED);
  }

  const wishLength = Math.sqrt(wishX * wishX + wishY * wishY + wishZ * wishZ);
  const wishSpeed = Math.min(wishLength, maxSpeed) * WATER_MOVE_SPEED_MULTIPLIER;

  // Water friction: a plain proportional drag on the whole velocity, with no stop speed.
  const velocity = ctx.velocity;
  const speed = length(velocity);
  let newSpeed = 0;
  if (speed !== 0) {
    newSpeed = speed - dt * speed * FRICTION * ctx.surfaceFriction;
    if (newSpeed < WATER_MIN_SPEED) newSpeed = 0;
    scale(velocity, velocity, newSpeed / speed);
  }

  // Water acceleration compares the wish speed with the total speed, not with
  // the speed along the wish direction, so there is no strafe gain under water.
  if (wishSpeed >= WATER_MIN_SPEED) {
    const addSpeed = wishSpeed - newSpeed;
    if (addSpeed > 0) {
      const accelSpeed = Math.min(ACCELERATE * wishSpeed * dt * ctx.surfaceFriction, addSpeed);
      const perUnitWish = accelSpeed / wishLength;
      velocity.x += wishX * perUnitWish;
      velocity.y += wishY * perUnitWish;
      velocity.z += wishZ * perUnitWish;
    }
  }

  const dest = addScaled(ctx.moveEnd, ctx.origin, velocity, dt);
  const direct = ctx.world.trace(ctx.origin, dest, ctx.mins, ctx.maxs, ctx.traceResult);
  if (direct.fraction === 1) {
    // "Assume it is a stair or a slope, so press down from stepheight above."
    set(stepProbeStart, dest.x, dest.y + WATER_STEP_PROBE_HEIGHT, dest.z);
    const down = ctx.world.trace(stepProbeStart, dest, ctx.mins, ctx.maxs, ctx.traceResult);
    if (!down.startSolid && !down.allSolid) {
      copy(ctx.origin, down.endPos);
      return;
    }
    tryPlayerMove(ctx, dt);
    return;
  }

  // Blocked. Only a swimmer with ground underfoot (wading along the bottom) climbs steps.
  if (!ctx.onGround) {
    tryPlayerMove(ctx, dt);
    return;
  }
  stepMove(ctx, dt);
}
