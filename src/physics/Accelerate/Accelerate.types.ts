/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
/**
 * CCSGameMovement::Accelerate's movement-state modifiers.
 */
export interface AccelerateModifiers {
  /** Duck (crouchSpeed / runSpeed) or walk (walkSpeed / runSpeed) multiplier on the acceleration scale; 1 otherwise. */
  speedFactor: number;
  /** Walk key held and not ducking: acceleration fades out just below the walk goal speed. */
  walking: boolean;
  /** Source before CS:GO: the step scales with the wished speed alone, and the other two do nothing. Absent means off. */
  byWishSpeed?: boolean;
}
