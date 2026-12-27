/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */

// JavaScript leaves the last bits of Math.sin, Math.cos, Math.exp and
// Math.hypot to each engine, so the same inputs drift apart between browsers.
// These use only + - * /, which IEEE 754 defines exactly: a run replays bit
// for bit everywhere. Physics code must use them instead of the Math versions.

/** pi/2 in two parts. The first has 33 bits, so a whole multiple of it is exact up to 2^20 quarter turns. */
const HALF_PI_HIGH = 1.5707963267341256;
const HALF_PI_LOW = 6.077100506506192e-11;
const QUARTERS_PER_RADIAN = 0.6366197723675814;

const LN2 = 0.6931471805599453;
/** Enough terms for |x| <= ln(2) / 2. */
const EXP_TERMS = 16;
/** Results outside these powers of two are 0 or Infinity as a double. */
const MIN_EXPONENT = -1075;
const MAX_EXPONENT = 1024;

/** Taylor series of sin, for |x| <= pi/4. */
function sinNearZero(x: number): number {
  const z = x * x;
  const tail =
    -1 / 6 + z * (1 / 120 + z * (-1 / 5040 + z * (1 / 362880 + z * (-1 / 39916800 + z * (1 / 6227020800 + z * (-1 / 1307674368000))))));
  return x + x * z * tail;
}

/** Taylor series of cos, for |x| <= pi/4. */
function cosNearZero(x: number): number {
  const z = x * x;
  const tail =
    1 / 24 + z * (-1 / 720 + z * (1 / 40320 + z * (-1 / 3628800 + z * (1 / 479001600 + z * (-1 / 87178291200 + z * (1 / 20922789888000))))));
  return 1 - (z / 2 - z * z * tail);
}

/** sin(x + quarters * pi/2), for |x| <= pi/4. */
function sinOfQuarter(x: number, quarters: number): number {
  const value = (quarters & 1) === 0 ? sinNearZero(x) : cosNearZero(x);
  return (quarters & 2) === 0 ? value : -value;
}

/** Sine of an angle in radians, the same in every JavaScript engine. */
export function sin(radians: number): number {
  const quarters = Math.round(radians * QUARTERS_PER_RADIAN);
  return sinOfQuarter(radians - quarters * HALF_PI_HIGH - quarters * HALF_PI_LOW, quarters);
}

/** Cosine of an angle in radians, the same in every JavaScript engine. */
export function cos(radians: number): number {
  const quarters = Math.round(radians * QUARTERS_PER_RADIAN);
  return sinOfQuarter(radians - quarters * HALF_PI_HIGH - quarters * HALF_PI_LOW, quarters + 1);
}

/** e to the power of x, the same in every JavaScript engine. */
export function exp(x: number): number {
  const exponent = Math.round(x / LN2);
  if (exponent < MIN_EXPONENT) return 0;
  if (exponent > MAX_EXPONENT) return Infinity;
  const rest = x - exponent * LN2;
  let result = 1;
  for (let term = EXP_TERMS; term > 0; term--) result = 1 + (result * rest) / term;
  const factor = exponent < 0 ? 0.5 : 2;
  for (let i = Math.abs(exponent); i > 0; i--) result *= factor;
  return result;
}
