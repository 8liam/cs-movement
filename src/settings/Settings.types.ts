/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
import type { StaminaSettings } from '../physics/Stamina/Stamina.types.js';
import type { PerfSettings } from '../physics/PerfBonus/PerfBonus.types.js';
import type { GAMES } from '../player/Body/Body.config.js';

export type { StaminaSettings, PerfSettings };

export interface CrosshairSettings {
  color: string;
  size: number; // arm length, px
  thickness: number; // px
  gap: number; // px from center to arm start
  outline: boolean;
  dot: boolean;
  tStyle: boolean; // no top arm
}

export type Game = (typeof GAMES)[number];

export interface Settings {
  /**
   * Whose player this is. 'css' is Counter-Strike: Source: a smaller hull (62
   * and 45 units tall, not 72 and 54), its duck and its ground acceleration.
   * Everything else stays as the other settings say. Choose it before the
   * player is made, or respawn after a change. Absent means 'csgo'.
   */
  game?: Game;
  sensitivity: number;
  mYaw: number; // deg per mouse count, CS:GO's m_yaw/m_pitch
  fov: number; // horizontal FOV in CS:GO 4:3 terms
  tickRate: number;
  autobhop: boolean;
  /** sv_enablebunnyhopping 0 — clamp takeoff speed to 1.1 × maxspeed. */
  bhopSpeedClamp: boolean;
  /**
   * "nopre" (stock CS:GO behavior; false disables Source's always-on ground
   * clamp, for bhop-assist style play): air-strafe/prestrafe speed gain (see airAccelerate) is left
   * completely unrestricted — this does NOT cap AirMove. Instead it puts a
   * hard ceiling on GROUND speed at the player's current max speed: land
   * with more than that (from prestrafing, an uncapped bhop chain, a
   * perfect-bhop carry, ...) and walkMove clamps it down the moment you're
   * grounded and moving under your own power. You can still build wild air
   * speed for style/tech; you just can't cash it in as a permanent ground
   * sprint.
   */
  noPrestrafe: boolean;
  /**
   * KZTimer's prestrafe: turning with a strafe key while running raises
   * runSpeed by up to 10.4% (276 of 250). W, A and D together count too. Use it
   * with noPrestrafe on. Absent means off.
   */
  kztPrestrafe?: boolean;
  /**
   * GOKZ's SimpleKZ: turning at up to 90 degrees a second while running adds up
   * to 26.5 u/s, and a perfect hop takes off with 0.2 times the landing speed
   * and 200. Use it with noPrestrafe on. Absent means off.
   */
  simpleKz?: boolean;
  /** The most horizontal speed a jump leaves the ground with. KZTimer has 380. Absent means no limit. */
  maxJumpSpeed?: number;
  /** sv_friction, on the ground and in water. Absent means FRICTION, 5.2. */
  friction?: number;
  /** sv_accelerate, on the ground and in water. Absent means ACCELERATE, 5.5. */
  accelerate?: number;
  airAccelerate: number;
  runSpeed: number;
  walkSpeed: number;
  crouchSpeed: number;
  /**
   * sv_ladder_scale_speed: scale on the climb velocity. 0.78 climbs straight
   * up at 156 u/s, 1 at 200. The jump off a ladder and the shove off its foot
   * are not scaled. As in the engine, a value above 1 counts as 1, and 0 or
   * less turns the scale off, which also climbs at 200. Absent means
   * LADDER_SCALE_SPEED, so settings from before 0.6.3 still work.
   */
  ladderScaleSpeed?: number;
  showSpeed: boolean;
  showFps: boolean;
  showDebug: boolean;
  viewPunch: boolean;
  crosshair: CrosshairSettings;
  stamina: StaminaSettings;
  perf: PerfSettings;
}
