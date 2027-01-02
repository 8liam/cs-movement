/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import type { Settings } from '../../settings/Settings.types.js';
import { CSGO_BODY, CSS_BODY } from './Body.config.js';
import type { PlayerBody } from './Body.types.js';

/** The body of a player with these settings. */
export function bodyOf(settings: Pick<Settings, 'game'>): PlayerBody {
  return settings.game === 'css' ? CSS_BODY : CSGO_BODY;
}
