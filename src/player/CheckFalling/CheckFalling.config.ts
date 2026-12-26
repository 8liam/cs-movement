/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
/** Landing slower than this does not punch the view. */
export const LAND_PUNCH_MIN_FALL_SPEED = 250;
/** View punch per unit of fall speed above the minimum. */
export const LAND_PUNCH_PER_FALL_SPEED = 0.012;
export const LAND_PUNCH_MAX = 10;
