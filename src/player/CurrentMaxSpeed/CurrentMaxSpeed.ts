/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import type { AccelerateModifiers } from '../../physics/Accelerate/Accelerate.types.js';
import { length } from '../../math/vec3.js';
import { staminaSpeedMultiplier } from '../../physics/Stamina/Stamina.js';
import type { MovementContext } from '../MovementContext.js';
import { WALK_CAP_LEEWAY } from './CurrentMaxSpeed.config.js';

/** IN_DUCK || m_bDucking || FL_DUCKING: any duck-related state, including transitions. */
export function isDuckingState(ctx: MovementContext): boolean {
  return ctx.duckHeld || ctx.ducking || ctx.duckFlag;
}

/** The walk key is ignored while ducking. */
export function isWalkKeyActive(ctx: MovementContext): boolean {
  return ctx.input.walk && !isDuckingState(ctx);
}

/**
 * HandleDuckingSpeedCrop: max speed (and the move vector) scale by
 * crouchSpeed/runSpeed lerped by how far into the duck the player is, so
 * the crop eases in and out with the duck amount rather than switching.
 */
export function duckSpeedModifier(ctx: MovementContext): number {
  if (!isDuckingState(ctx)) return 1;
  const full = ctx.settings.crouchSpeed / ctx.settings.runSpeed;
  return full * ctx.duckFrac + 1 - ctx.duckFrac;
}

/**
 * CheckParameters: the max speed a command starts with. It must run before
 * the stamina recovery and before the duck update, because CS:GO judges the
 * walk key on the velocity and duck state the command arrives with and the
 * fatigue on the stamina it arrives with. The walk cap only applies once the
 * player has slowed to within 25 u/s of walk speed ("let the player
 * decelerate"). The duck crop comes later (see cropMaxSpeedForDuck).
 */
export function commandMaxSpeed(ctx: MovementContext): number {
  let speed = ctx.settings.runSpeed * ctx.kztPrestrafe.active * ctx.simpleKz.active;
  if (isWalkKeyActive(ctx) && length(ctx.velocity) < ctx.settings.walkSpeed + WALK_CAP_LEEWAY) {
    speed = ctx.settings.walkSpeed;
  }
  if (ctx.settings.stamina.enabled) speed *= staminaSpeedMultiplier(ctx.stamina);
  return speed;
}

/** HandleDuckingSpeedCrop, the last statement of Duck(): crop this tick's max speed by the duck amount. */
export function cropMaxSpeedForDuck(ctx: MovementContext): void {
  ctx.maxSpeed *= duckSpeedModifier(ctx);
}

const modifiers: AccelerateModifiers = { speedFactor: 1, walking: false };
const BY_WISH_SPEED: AccelerateModifiers = { speedFactor: 1, walking: false, byWishSpeed: true };

/** CCSGameMovement::Accelerate's duck/walk state, derived from the live context. Reused object. */
export function accelerateModifiers(ctx: MovementContext): AccelerateModifiers {
  if (ctx.settings.game === 'css') return BY_WISH_SPEED;
  const { runSpeed, crouchSpeed, walkSpeed } = ctx.settings;
  const ducking = isDuckingState(ctx);
  const walking = isWalkKeyActive(ctx);
  modifiers.walking = walking;
  // Unlike the max-speed crop, Accelerate applies the full duck factor as soon
  // as any duck state is active — it is not eased by the duck amount.
  modifiers.speedFactor = ducking ? crouchSpeed / runSpeed : walking ? walkSpeed / runSpeed : 1;
  return modifiers;
}
