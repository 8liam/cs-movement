/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import type { Vec3 } from '../../math/vec3.js';

/** How big a player is and where their eyes are, all in units above the feet. */
export interface PlayerBody {
  readonly standHeight: number;
  readonly duckHeight: number;
  /** What a client renders from. */
  readonly eyeStand: number;
  readonly eyeDuck: number;
  /** What the movement code uses, for water. */
  readonly viewStand: number;
  readonly viewDuck: number;
  /** How far the feet move when the player ducks or stands up in the air: half of the difference in height. */
  readonly airDuckShift: number;
  readonly mins: Vec3;
  readonly standMaxs: Vec3;
  readonly duckMaxs: Vec3;
}
