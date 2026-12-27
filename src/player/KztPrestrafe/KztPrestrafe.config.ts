/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
/**
 * The numbers KZTimer plays with. It counts them per tick at 128 ticks. Here
 * they are per second, so other tick rates come close.
 */
/** Most of the prestrafe: 276 of 250. */
export const KZT_BOOST_MAX = 1.104;
/** Taken off as soon as the boost is over its most, so a long turn stays a little under 276. */
export const KZT_BOOST_RECOIL = 0.007;
/** Gained for each second of turning, and from KZT_FASTER_FROM on. */
export const KZT_BOOST_GAIN = 0.2304;
export const KZT_BOOST_FASTER_GAIN = 0.256;
export const KZT_FASTER_FROM = 1.04;
/** Seconds of turning until the gain is used up. */
export const KZT_TURN_TIME = 75 / 128;
/** From then on some ticks gain, and the others lose this much a second. */
export const KZT_BOOST_FADE = 0.576;
/** Lost for each second of turning against the strafe key. */
export const KZT_BOOST_AGAINST = 5.12;
/** Seconds that the boost stays after the last turn. */
export const KZT_BOOST_KEEPS = 0.2;
/** No boost at or below this speed. */
export const KZT_MIN_SPEED = 248.9;
