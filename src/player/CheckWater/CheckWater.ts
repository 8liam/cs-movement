/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
// Provenance (cstrike15_src@f82112a, game/shared/gamemovement.cpp; unchanged in
// the March 2019 CS:GO source): CGameMovement::CheckWater /
// GetWaterCheckPosition / GetWaterContentsForPointCached /
// ResetGetWaterContentsForPointCache, and SetDuckedEyeOffset for the view offset.

import { simpleSpline } from '../../math/spline.js';
import { copy, vec3 } from '../../math/vec3.js';
import type { MovementContext } from '../MovementContext.js';
import {
  VIEW_OFFSET_DUCK,
  VIEW_OFFSET_STAND,
  WATER_FEET_PROBE_HEIGHT,
  WATER_LEVEL,
  WATER_PROBE_REUSE_DIST_SQ,
} from './CheckWater.config.js';
import type { WaterLevel, WaterProbe, WaterProbes } from './CheckWater.types.js';

const FEET_PROBE = 0;
const WAIST_PROBE = 1;
const EYES_PROBE = 2;

// Scratch, reused every call (checkWater is not re-entrant).
const probePoint = vec3();

function createWaterProbe(): WaterProbe {
  return { valid: false, point: vec3(), inWater: false };
}

export function createWaterProbes(): WaterProbes {
  return [createWaterProbe(), createWaterProbe(), createWaterProbe()];
}

/** Start of a tick: every probe looks at the world again on its first sample. */
export function resetWaterProbes(ctx: MovementContext): void {
  for (const probe of ctx.waterProbes) probe.valid = false;
}

/**
 * player->GetViewOffset().z: the eye height movement uses, eased between the
 * standing and ducked offsets by the duck amount. The server's exact 64 / 46,
 * not the networked value a client renders from.
 */
export function viewOffset(ctx: MovementContext): number {
  return VIEW_OFFSET_STAND + (VIEW_OFFSET_DUCK - VIEW_OFFSET_STAND) * simpleSpline(ctx.duckFrac);
}

/**
 * Is `probePoint` under water? Source keeps one sample per probe per tick and
 * only refreshes it once the probe has moved more than a unit, so a re-check
 * after a short move answers with where the probe was. That is part of how the
 * game behaves (it decides, for one, whether the second half of gravity lands
 * on the tick a slow player's waist crosses the surface), so it is kept.
 */
function sampleWater(ctx: MovementContext, slot: number): boolean {
  const probe = ctx.waterProbes[slot];
  const dx = probePoint.x - probe.point.x;
  const dy = probePoint.y - probe.point.y;
  const dz = probePoint.z - probe.point.z;
  if (!probe.valid || dx * dx + dy * dy + dz * dz > WATER_PROBE_REUSE_DIST_SQ) {
    probe.inWater = ctx.world.isPointInWater(probePoint);
    copy(probe.point, probePoint);
    probe.valid = true;
  }
  return probe.inWater;
}

/**
 * Sets ctx.waterLevel from three probes up the middle of the hull: one unit
 * above the feet, the hull's mid height, and the eyes. Each is only looked at
 * when the one below is wet. Returns true when at least waist-deep, which is
 * where walking stops and swimming starts.
 */
export function checkWater(ctx: MovementContext): boolean {
  if (ctx.world.water.length === 0) {
    ctx.waterLevel = WATER_LEVEL.NotInWater;
    return false;
  }

  const { origin, mins, maxs } = ctx;
  probePoint.x = origin.x + (mins.x + maxs.x) * 0.5;
  probePoint.z = origin.z + (mins.z + maxs.z) * 0.5;

  let level: WaterLevel = WATER_LEVEL.NotInWater;
  probePoint.y = origin.y + mins.y + WATER_FEET_PROBE_HEIGHT;
  if (sampleWater(ctx, FEET_PROBE)) {
    level = WATER_LEVEL.Feet;
    probePoint.y = origin.y + (mins.y + maxs.y) * 0.5;
    if (sampleWater(ctx, WAIST_PROBE)) {
      level = WATER_LEVEL.Waist;
      probePoint.y = origin.y + viewOffset(ctx);
      if (sampleWater(ctx, EYES_PROBE)) level = WATER_LEVEL.Eyes;
    }
  }

  ctx.waterLevel = level;
  return level > WATER_LEVEL.Feet;
}
