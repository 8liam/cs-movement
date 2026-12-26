/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
/** WATERJUMP_HEIGHT: the ledge must be open this far above the eyes. */
export const WATERJUMP_HEIGHT = 8;
/** How far ahead CheckWaterJump looks for the wall, and for open space above it. */
export const WATERJUMP_PROBE_DISTANCE = 24;
/** Sinking faster than this (just jumped in) never starts a water jump. */
export const WATERJUMP_MAX_SINK_SPEED = 180;
/** The stored horizontal velocity is the wall normal times this, so it points into the wall. */
export const WATERJUMP_PUSH_SPEED = -50;
/** Upward velocity a water jump starts with. */
export const WATERJUMP_UP_VELOCITY = 256;
/** m_flWaterJumpTime when a water jump starts, in milliseconds. */
export const WATERJUMP_DURATION_MS = 2000;
/** WaterJump clamps the timer to this before counting it down. */
export const WATERJUMP_MAX_TIME_MS = 10000;
/** How far below the open space the landing spot may be. */
export const WATERJUMP_LANDING_PROBE_DEPTH = 1024;
/** The timer is in milliseconds and counts down by 1000 * frametime. */
export const WATERJUMP_MS_PER_SECOND = 1000;
