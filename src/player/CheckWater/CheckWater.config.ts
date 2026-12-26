/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */

/** Source's WL_* water levels: which of the three body probes are under water. */
export const WATER_LEVEL = {
  NotInWater: 0,
  Feet: 1,
  Waist: 2,
  Eyes: 3,
} as const;

/** The feet probe sits this far above the hull bottom (GetWaterCheckPosition: mins.z + 1). */
export const WATER_FEET_PROBE_HEIGHT = 1;
/** VEC_VIEW.z: the standing view offset the server moves with. The eyes probe sits here. */
export const VIEW_OFFSET_STAND = 64;
/** VEC_DUCK_VIEW.z: the fully ducked view offset. */
export const VIEW_OFFSET_DUCK = 46;
/**
 * GetWaterContentsForPointCached: within one tick, a probe that has moved no
 * more than this far (squared distance) from where it was last sampled reuses
 * that sample instead of looking at the world again.
 */
export const WATER_PROBE_REUSE_DIST_SQ = 1;
