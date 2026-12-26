/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import { STEP_HEIGHT } from '../StepMove/StepMove.config.js';

/** With no movement keys and no jump, the wish velocity points down at this speed ("drift towards bottom"). */
export const WATER_SINK_SPEED = 60;
/** sv_water_movespeed_multiplier: the wish speed is cut to this share of max speed. */
export const WATER_MOVE_SPEED_MULTIPLIER = 0.8;
/** Swimming forward while looking up adds forwardmove * forward.z * this to the upward wish ("exaggerate upward movement"). */
export const WATER_UPWARD_EXAGGERATION = 2;
/** Water friction stops the player below this speed, and a wish speed below it does not accelerate. */
export const WATER_MIN_SPEED = 0.1;
/** A free swim move is re-traced downward from this far above its destination (step size + 1). */
export const WATER_STEP_PROBE_HEIGHT = STEP_HEIGHT + 1;
