/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
/** What KZTimer's prestrafe remembers from tick to tick. Plain numbers, so a replay or a rollback can copy it. */
export interface KztPrestrafeState {
  /** Times the running speed. It outlasts a tick without a strafe key, although that tick does not use it. */
  boost: number;
  /** The part of it that this tick runs with. 1 in the air. */
  active: number;
  /** Seconds of turning since the strafe keys were last let go of. */
  turned: number;
  /** Seconds since the last turn. */
  still: number;
  /** The yaw of the last tick. */
  yaw: number;
}
