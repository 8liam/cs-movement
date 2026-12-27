/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
/**
 * The numbers GOKZ's SimpleKZ mode plays with. It counts them per tick at 128
 * ticks. Here they are per second, so other tick rates come close.
 */
/** Most speed a prestrafe adds, in units a second: 276.5 of 250. */
export const SKZ_BONUS_MAX = 26.54321;
/** Gained for each second of turning at the full rate. */
export const SKZ_BONUS_GAIN = 44.8;
/** Lost for each second in the air. */
export const SKZ_BONUS_FADE = 36.1472;
/** Degrees a second. Turning faster than this gives no more. */
export const SKZ_TURN_RATE = 90;
/** The rate that counts falls by this much a second at most. */
export const SKZ_TURN_RATE_FADE = 256;
/** Seconds without a turn that are forgiven, and made up for by the next one. */
export const SKZ_GRACE = 3 / 128;
/** Slower than this counts as standing still. */
export const SKZ_MIN_SPEED = 0.000001;
/** A hop still counts as perfect after this many ticks on the ground, for someone who pressed jump too early. */
export const SKZ_PERFECT_GROUND_TICKS = 2;
/** Seconds since that early press. */
export const SKZ_PERFECT_PRESS = 3 / 128;
/** A perfect hop keeps the speed up to this much of it and this many units a second. */
export const SKZ_TAKEOFF_PART = 0.2;
export const SKZ_TAKEOFF_BASE = 200;
