/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import { PLAYER_MAX_SPEED } from '../../constants.js';
import { length, length2D, scale } from '../../math/vec3.js';
import { finishGravity } from '../Gravity/Gravity.js';
import { addStamina, staminaJumpMultiplier } from '../../physics/Stamina/Stamina.js';
import { WATER_LEVEL } from '../CheckWater/CheckWater.config.js';
import { applySimpleKzTakeoff } from '../SimpleKz/SimpleKz.js';
import type { MovementContext } from '../MovementContext.js';
import { BHOP_MAX_SPEED_FACTOR, JUMP_VELOCITY, SWIM_JUMP_VELOCITY } from './Jump.config.js';

export function checkJump(ctx: MovementContext, dt: number): void {
  if (!ctx.input.jump) return;
  // "See if we are waterjumping. If so, decrement count and return." The
  // timer is in milliseconds and this takes seconds off it, as the C++ does.
  if (ctx.waterJumpTime !== 0) {
    ctx.waterJumpTime = Math.max(0, ctx.waterJumpTime - dt);
    return;
  }
  // "Swimming, not jumping": at least waist-deep, held jump pins vertical
  // velocity to 100 before the swim move. This is what bobs a player at the
  // surface: up at about 100 until the waist clears the water, then gravity.
  if (ctx.waterLevel >= WATER_LEVEL.Waist) {
    ctx.onGround = false;
    ctx.velocity.y = SWIM_JUMP_VELOCITY;
    return;
  }
  // "The player jumped so this bool will remain false until the player next
  // walks": set on every held jump that is not a swim push, grounded or not.
  ctx.hasWalkMovedSinceLastJump = false;
  if (!ctx.onGround) return;
  // Vanilla behavior: the press must happen on the ground — holding jump
  // from mid-air does nothing on landing. Autobhop skips that check.
  if (!ctx.settings.autobhop && ctx.oldJump) return;

  // Before CS:GO: "Cannot jump [while] in the unduck transition."
  if (ctx.settings.game === 'css' && ctx.ducking && ctx.duckFlag) return;

  // sv_enablebunnyhopping 0: clamp takeoff speed to 1.1 x max speed
  // (CCSGameMovement::PreventBunnyJumping), so hops don't compound speed.
  // The reference is player->m_flMaxspeed, which CS:GO fixes at 260 for
  // every weapon: not the weapon speed (250 with a knife) and not the
  // duck/walk-cropped mv->m_flMaxSpeed. So every takeoff clamps at 286. The
  // whole 3D velocity is scaled, exactly like the C++. A perfect-bhop carry
  // (below) can restore more than this, but everything else — a late
  // rejump, autobhop, or a surf-derived landing — is left exactly here.
  if (ctx.settings.bhopSpeedClamp) {
    const maxScaled = PLAYER_MAX_SPEED * BHOP_MAX_SPEED_FACTOR;
    const speed = length(ctx.velocity);
    if (speed > maxScaled) {
      scale(ctx.velocity, ctx.velocity, maxScaled / speed);
    }
  }

  applySimpleKzTakeoff(ctx, dt);

  const { maxJumpSpeed } = ctx.settings;
  if (maxJumpSpeed !== undefined) {
    const speed = length2D(ctx.velocity);
    if (speed > maxJumpSpeed) {
      ctx.velocity.x *= maxJumpSpeed / speed;
      ctx.velocity.z *= maxJumpSpeed / speed;
    }
  }

  if (ctx.settings.perf.enabled) {
    // A "perfect bhop" is a REAL, skill-timed instant rejump: manual input
    // only (autobhop can't have timing skill — it always re-fires the
    // instant it's able to, so it never qualifies, full stop), the tick
    // right after landing, and not off a landing that came from surfing
    // (surf speed isn't something you "cash in" this way). Anything else
    // gets nothing — no partial credit for a near-miss.
    const isPerfectBhop =
      !ctx.settings.autobhop &&
      ctx.hasJumpedBefore &&
      !ctx.surfedSinceGrounded &&
      ctx.groundTicksSinceLanding === 0;
    if (isPerfectBhop) {
      ctx.velocity.x = ctx.landingVelocity.x;
      ctx.velocity.z = ctx.landingVelocity.z;
      ctx.lastHopQuality = 'perfect';
    } else {
      ctx.lastHopQuality = 'normal';
    }
  }

  const startY = ctx.velocity.y;
  // CCSGameMovement::CheckJumpButton: a ducking jump SETS vertical velocity;
  // a standing one ADDS to it, so it keeps the half-tick of gravity that
  // StartGravity already took off. Then the second half is applied right
  // here (FinishGravity), before the move — a standing jump therefore moves
  // with jump - g*dt on its first tick, not jump - g*dt/2.
  if (ctx.ducking || ctx.duckFlag) ctx.velocity.y = JUMP_VELOCITY;
  else ctx.velocity.y += JUMP_VELOCITY;
  // Fatigue scales the whole vertical velocity, using the stamina the player
  // arrived with (this jump's own cost is added afterwards).
  if (ctx.settings.stamina.enabled) ctx.velocity.y *= staminaJumpMultiplier(ctx.stamina);
  finishGravity(ctx, dt);
  // OnJump: the cost is proportional to the vertical velocity the jump added.
  if (ctx.settings.stamina.enabled) {
    const { jumpCost, max } = ctx.settings.stamina;
    ctx.stamina = addStamina(ctx.stamina, jumpCost * (ctx.velocity.y - startY), max);
  }
  ctx.onGround = false;
  ctx.hasJumpedBefore = true;
  // Starting a brand-new flight either way — any surf touch from before
  // this takeoff is no longer relevant to whatever happens next.
  ctx.surfedSinceGrounded = false;
}
