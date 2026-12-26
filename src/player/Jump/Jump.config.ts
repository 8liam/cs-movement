/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
export const JUMP_HEIGHT = 57; // jump apex, units
// sv_jump_impulse, CS:GO's default to the digit: sqrt(2 * 800 * 57) cut to six decimals.
export const JUMP_VELOCITY = 301.993377;
// sv_enablebunnyhopping 0: speed is clamped to 1.1 x player max speed (260,
// not the weapon's 250) on every takeoff, so hops top out at 286.
export const BHOP_MAX_SPEED_FACTOR = 1.1;
/** CheckJumpButton at least waist-deep in water: no jump, vertical velocity is set to this every tick jump is held. */
export const SWIM_JUMP_VELOCITY = 100;
