/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import type { Vec3 } from '../../math/vec3.js';
import type { WATER_LEVEL } from './CheckWater.config.js';

/** 0 not in water, 1 feet, 2 waist (swimming starts here), 3 eyes. */
export type WaterLevel = (typeof WATER_LEVEL)[keyof typeof WATER_LEVEL];

/** One body probe's last water sample this tick. */
export interface WaterProbe {
  /** False until the probe is sampled for the first time this tick. */
  valid: boolean;
  point: Vec3;
  inWater: boolean;
}

/** Feet, waist and eyes probes, in that order. */
export type WaterProbes = readonly [WaterProbe, WaterProbe, WaterProbe];
