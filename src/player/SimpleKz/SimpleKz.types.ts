/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
/** What SimpleKZ's prestrafe remembers from tick to tick. Plain numbers, so a replay or a rollback can copy it. */
export interface SimpleKzState {
  /** Units a second on top of the running speed. */
  bonus: number;
  /** The same as a factor of the running speed. It goes on in the air, and falls there. */
  boost: number;
  /** The part of it that this tick runs with. 1 in the air. */
  active: number;
  /** The factor at the last landing. A perfect hop takes off with it. */
  landed: number;
  /** Degrees a second that the prestrafe counts with. */
  turnRate: number;
  /** Seconds since the last turn that counted. */
  still: number;
  isTurningLeft: boolean;
  wasOnGround: boolean;
  /** Seconds since jump was last down. */
  sinceJump: number;
  /** The yaw of the last tick. */
  yaw: number;
}
