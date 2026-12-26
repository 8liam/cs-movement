/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
export const DIST_EPSILON = 0.03125; // Source's trace epsilon (1/32 unit)
export const UP_NORMAL_Y = 1; // normal.y of a face that points straight up
/**
 * Brush contents bits, as in Source's bspflags.h. A ladder brush is solid to
 * the player and carries the ladder bit as well.
 */
export const CONTENTS_SOLID = 0x1;
export const CONTENTS_WATER = 0x20;
export const CONTENTS_LADDER = 0x20000000;
/** "Never updated" start value of a sweep's enter fraction (NEVER_UPDATED). */
export const ENTER_FRACTION_UNSET = -9999;
/** FLT_MAX: the inverse of a zero delta, and the open ends of a slab interval. */
export const FLT_MAX = 3.4028234663852886e38;
/** Padding of the broadphase bounds around a sweep, in units. */
export const SWEEP_BOUNDS_PAD = 1;
/** An axis-aligned brush with exactly these six sides is traced as a box (cboxbrush_t). */
export const BOX_SIDES = 6;
/** One bit per side of a box, to check that a brush has all six. */
export const BOX_FACE = { minX: 1, maxX: 2, minY: 4, maxY: 8, minZ: 16, maxZ: 32 } as const;
export const BOX_ALL_FACES = 63;
/** Half: a hull's centre and extents from its mins and maxs. */
export const HALF = 0.5;
/** Ray_t::Init: a hull whose squared half-size is below this is traced as a ray. */
export const RAY_EXTENT_SQ_MAX = 1e-6;
