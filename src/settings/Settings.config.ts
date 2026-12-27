/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
import { CROUCH_SPEED, DEFAULT_TICK_RATE, RUN_SPEED, WALK_SPEED } from '../constants.js';
import { LADDER_SCALE_SPEED } from '../player/Ladder/Ladder.config.js';
import { M_YAW } from '../player/MouseInput/MouseInput.config.js';
import { AIR_ACCELERATE } from '../physics/AirAccelerate/AirAccelerate.config.js';
import { DEFAULT_STAMINA_SETTINGS } from '../physics/Stamina/Stamina.config.js';
import { DEFAULT_PERF_SETTINGS } from '../physics/PerfBonus/PerfBonus.config.js';
import type { Settings } from './Settings.types.js';

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1.5,
  mYaw: M_YAW,
  fov: 90,
  tickRate: DEFAULT_TICK_RATE,
  autobhop: true,
  bhopSpeedClamp: true,
  noPrestrafe: true,
  airAccelerate: AIR_ACCELERATE,
  runSpeed: RUN_SPEED,
  walkSpeed: WALK_SPEED,
  crouchSpeed: CROUCH_SPEED,
  ladderScaleSpeed: LADDER_SCALE_SPEED,
  showSpeed: true,
  showFps: true,
  showDebug: true,
  viewPunch: false,
  crosshair: {
    color: '#00ff00',
    size: 6,
    thickness: 2,
    gap: 4,
    outline: true,
    dot: false,
    tStyle: false,
  },
  stamina: { ...DEFAULT_STAMINA_SETTINGS },
  perf: { ...DEFAULT_PERF_SETTINGS },
};

/** A copy that shares nothing with the defaults, for a mode that runs at 128 ticks and has no auto bhop. */
function modeSettings(own: Partial<Settings>): Settings {
  return {
    ...DEFAULT_SETTINGS,
    crosshair: { ...DEFAULT_SETTINGS.crosshair },
    stamina: { ...DEFAULT_SETTINGS.stamina },
    perf: { ...DEFAULT_SETTINGS.perf },
    tickRate: 128,
    autobhop: false,
    noPrestrafe: true,
    ...own,
  };
}

/**
 * KZTimer, the CS:GO KZ mode that GOKZ also has as "KZTimer": its prestrafe,
 * the 380 cap on jumps, and the cvars its servers enforce. It runs at 128 ticks
 * only, and has no auto bhop. Clone it like DEFAULT_SETTINGS.
 */
export const KZT_SETTINGS: Settings = modeSettings({
  bhopSpeedClamp: false,
  kztPrestrafe: true,
  maxJumpSpeed: 380,
  friction: 5,
  accelerate: 6.5,
  airAccelerate: 100,
  ladderScaleSpeed: 1,
});

/**
 * GOKZ's SimpleKZ mode: its own prestrafe and takeoff speed, and its cvars. It
 * runs at 128 ticks only, and has no auto bhop. Clone it like DEFAULT_SETTINGS.
 */
export const SKZ_SETTINGS: Settings = modeSettings({
  bhopSpeedClamp: false,
  simpleKz: true,
  friction: 5.2,
  accelerate: 6.5,
  airAccelerate: 100,
  ladderScaleSpeed: 1,
});

/** GOKZ's Vanilla mode: CS:GO as it comes, at 128 ticks. Clone it like DEFAULT_SETTINGS. */
export const VANILLA_SETTINGS: Settings = modeSettings({
  bhopSpeedClamp: true,
  friction: 5.2,
  accelerate: 5.5,
  airAccelerate: 12,
  ladderScaleSpeed: 0.78,
  stamina: { ...DEFAULT_SETTINGS.stamina, enabled: true },
});
