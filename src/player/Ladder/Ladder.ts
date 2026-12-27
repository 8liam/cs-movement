/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import { cos, sin } from '../../math/elementary.js';
import { addScaled, copy, cross, dot, normalize, scale, set, vec3 } from '../../math/vec3.js';
import { CONTENTS_LADDER, CONTENTS_SOLID, UP_NORMAL_Y } from '../../physics/Collision/Collision.config.js';
import type { TraceResult } from '../../physics/Collision/Collision.types.js';
import { checkWater } from '../CheckWater/CheckWater.js';
import { checkJump } from '../Jump/Jump.js';
import { DEG2RAD, type MovementContext } from '../MovementContext.js';
import { tryPlayerMove } from '../TryPlayerMove/TryPlayerMove.js';
import {
  LADDER_ANGLE,
  LADDER_DAMPEN,
  LADDER_DISTANCE,
  LADDER_DISTANCE_ATTACHED,
  LADDER_EDGE_GRAB_DISTANCE,
  LADDER_EDGE_GRAB_HEIGHT_DELTA,
  LADDER_EDGE_MAX_FALL_SPEED,
  LADDER_FLOOR_PROBE_DEPTH,
  LADDER_IGNORE_JUMP_TIME,
  LADDER_JUMP_OFF_SPEED,
  LADDER_SCALE_SPEED,
  LADDER_SCALE_SPEED_MAX,
  LADDER_SLOW_CLIMB_MODIFIER,
  LADDER_SPEED,
} from './Ladder.config.js';

const UP = vec3(0, 1, 0);
// Scratch, reused every call (ladderMove is not re-entrant).
const forward = vec3();
const right = vec3();
const wish = vec3();
const probeStart = vec3();
const probeEnd = vec3();
const perp = vec3();
const climbDir = vec3();
const lateral = vec3();
const intoFace = vec3();
const angleVec = vec3();
const floorPoint = vec3();

/** CCSGameMovement::OnLadder: the trace touched a ladder brush, and not its top. */
function isLadderHit(tr: TraceResult): boolean {
  if (tr.normal !== null && tr.normal.y === UP_NORMAL_Y) return false;
  return (tr.contents & CONTENTS_LADDER) !== 0;
}

/** CCSGameMovement::ClimbSpeed: crouching or walking up a ladder is slow. */
function climbSpeed(ctx: MovementContext): number {
  return ctx.duckHeld || ctx.input.walk ? LADDER_SPEED * LADDER_SLOW_CLIMB_MODIFIER : LADDER_SPEED;
}

/** The 3D view basis: looking up and pressing forward climbs, looking down descends. */
function viewVectors(ctx: MovementContext): void {
  const yawRad = ctx.yaw * DEG2RAD;
  const pitchRad = ctx.pitch * DEG2RAD;
  const cp = cos(pitchRad);
  set(forward, -sin(yawRad) * cp, sin(pitchRad), -cos(yawRad) * cp);
  set(right, cos(yawRad), 0, -sin(yawRad));
}

/**
 * "We may have walked off the edge of a cliff, check backward to see if we
 * can grab a ladder once over the edge." A player who walked (not jumped)
 * off a ledge and is barely falling is put on a ladder found behind them,
 * 6 units down. Leaves the trace that found it in ctx.traceResult.
 */
function catchCliffLadder(ctx: MovementContext): boolean {
  const v = ctx.velocity;
  if (!ctx.hasWalkMovedSinceLastJump || ctx.onLadder || ctx.onGround) return false;
  if (v.y > 0 || v.y <= -LADDER_EDGE_MAX_FALL_SPEED) return false;
  // "Lateral velocity present": the C++ wants both horizontal components non-zero.
  if (!(Math.abs(v.x) > 0 && Math.abs(v.z) > 0)) return false;

  set(probeStart, ctx.origin.x, ctx.origin.y - LADDER_EDGE_GRAB_HEIGHT_DELTA, ctx.origin.z);
  copy(wish, v);
  normalize(wish);
  addScaled(probeEnd, ctx.origin, wish, -LADDER_EDGE_GRAB_DISTANCE);
  const tr = ctx.world.trace(probeStart, probeEnd, ctx.mins, ctx.maxs, ctx.traceResult);
  if (tr.fraction === 1 || !isLadderHit(tr)) return false;

  // Already a climber here, so the grab below starts no jump grace period.
  ctx.onLadder = true;
  set(ctx.velocity, 0, 0, 0);
  copy(ctx.origin, tr.endPos);
  return true;
}

/**
 * CGameMovement::LadderMove. Looks for a ladder with a short hull trace:
 * along the wish direction for a walker (2 units), into the ladder for a
 * climber (10 units). On one, sets the climb velocity for this tick.
 *
 * Returns false when there is no ladder. Returns true otherwise, also on the
 * tick a held jump pushes the player off: ctx.onLadder is then already false
 * and the caller runs the walk move, as Source does after switching the
 * movetype inside LadderMove.
 */
export function ladderMove(ctx: MovementContext): boolean {
  // No ladder brush, no ladder hit: skip the traces.
  if (ctx.world.ladders.length === 0) return false;
  const fmove = (ctx.input.forward ? 1 : 0) - (ctx.input.back ? 1 : 0);
  const smove = (ctx.input.right ? 1 : 0) - (ctx.input.left ? 1 : 0);
  viewVectors(ctx);

  if (ctx.onLadder) {
    // Already climbing: keep looking into the ladder.
    set(wish, -ctx.ladderNormal.x, -ctx.ladderNormal.y, -ctx.ladderNormal.z);
  } else {
    // "Player is not attempting to move, no ladder behavior."
    if (fmove === 0 && smove === 0) return false;
    set(
      wish,
      forward.x * fmove + right.x * smove,
      forward.y * fmove + right.y * smove,
      forward.z * fmove + right.z * smove,
    );
    normalize(wish);
  }

  addScaled(probeEnd, ctx.origin, wish, ctx.onLadder ? LADDER_DISTANCE_ATTACHED : LADDER_DISTANCE);
  let tr = ctx.world.trace(ctx.origin, probeEnd, ctx.mins, ctx.maxs, ctx.traceResult);
  if (tr.fraction === 1 || !isLadderHit(tr)) {
    if (!catchCliffLadder(ctx)) return false;
    tr = ctx.traceResult;
  }

  // OnStartMoveTypeLadder: "ignore jumping ... to give us a chance to catch
  // the ladder without bouncing off".
  if (!ctx.onLadder) ctx.ladderJumpAllowedAt = ctx.time + LADDER_IGNORE_JUMP_TIME;
  ctx.onLadder = true;
  const n = ctx.ladderNormal;
  if (tr.normal === null) set(n, 0, 0, 0);
  else copy(n, tr.normal);

  // On the ground, or with solid a unit under the feet.
  set(floorPoint, ctx.origin.x, ctx.origin.y + ctx.mins.y - LADDER_FLOOR_PROBE_DEPTH, ctx.origin.z);
  const onFloor = ctx.world.pointContents(floorPoint) === CONTENTS_SOLID || ctx.onGround;

  // Each key adds its full climb speed. The two are not normalized, which is
  // CS:GO's fastclimb: aiming diagonally into the ladder with W and a strafe
  // key stacks both for about 1.41 times the climb speed.
  const speed = climbSpeed(ctx);
  const forwardSpeed = (ctx.input.forward ? speed : 0) - (ctx.input.back ? speed : 0);
  const rightSpeed = (ctx.input.right ? speed : 0) - (ctx.input.left ? speed : 0);

  if (ctx.input.jump) {
    // Level-triggered: a held jump pushes off once the grab grace period is
    // over. Until then the velocity is left as it is.
    if (ctx.ladderJumpAllowedAt <= ctx.time) {
      ctx.onLadder = false;
      scale(ctx.velocity, n, LADDER_JUMP_OFF_SPEED);
    }
    return true;
  }

  if (forwardSpeed === 0 && rightSpeed === 0) {
    set(ctx.velocity, 0, 0, 0);
    return true;
  }

  set(
    wish,
    forward.x * forwardSpeed + right.x * rightSpeed,
    forward.y * forwardSpeed + right.y * rightSpeed,
    forward.z * forwardSpeed + right.z * rightSpeed,
  );

  // Split the wish into the part going into the ladder face and the part
  // along it, and turn the first into movement up the ladder.
  cross(perp, UP, n);
  normalize(perp);
  const normalVel = dot(wish, n);
  scale(intoFace, n, normalVel);
  set(lateral, wish.x - intoFace.x, wish.y - intoFace.y, wish.z - intoFace.z);
  cross(climbDir, n, perp);

  // "Make ladders easier to climb in cstrike": moving off the face at a
  // steep angle gets its sideways drift damped.
  const climbDist = dot(climbDir, lateral);
  const perpDist = dot(perp, lateral);
  set(
    angleVec,
    perp.x * perpDist + intoFace.x,
    perp.y * perpDist + intoFace.y,
    perp.z * perpDist + intoFace.z,
  );
  normalize(angleVec);
  if (dot(angleVec, n) < LADDER_ANGLE) {
    set(
      lateral,
      climbDir.x * climbDist + perp.x * LADDER_DAMPEN * perpDist,
      climbDir.y * climbDist + perp.y * LADDER_DAMPEN * perpDist,
      climbDir.z * climbDist + perp.z * LADDER_DAMPEN * perpDist,
    );
  }

  addScaled(ctx.velocity, lateral, climbDir, -normalVel);
  // Source only scales when the cvar is above 0, so 0 climbs unscaled.
  const scaleSpeed = Math.min(ctx.settings.ladderScaleSpeed ?? LADDER_SCALE_SPEED, LADDER_SCALE_SPEED_MAX);
  if (scaleSpeed > 0) scale(ctx.velocity, ctx.velocity, scaleSpeed);

  // "On ground moving away from the ladder": shove off it.
  if (onFloor && normalVel > 0) addScaled(ctx.velocity, ctx.velocity, n, LADDER_SPEED);
  return true;
}

/**
 * CGameMovement::FullLadderMove: the move of a tick spent on a ladder. No
 * gravity, no fall check and no recategorize. CheckJumpButton still runs, so
 * a held jump pushes a submerged climber up, and a climber with ground under
 * the feet during the grab grace period does a real jump.
 */
export function fullLadderMove(ctx: MovementContext, dt: number): void {
  checkWater(ctx);
  checkJump(ctx, dt);
  tryPlayerMove(ctx, dt);
}
