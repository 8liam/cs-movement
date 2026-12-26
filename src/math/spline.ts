/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */

/** Valve's SimpleSpline: eases 0..1 with zero slope at both ends. */
export function simpleSpline(t: number): number {
  return 3 * t * t - 2 * t * t * t;
}
