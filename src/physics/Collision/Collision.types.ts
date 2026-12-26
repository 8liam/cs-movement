/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
import type { Vec3 } from '../../math/vec3.js';

export interface Plane {
  normal: Vec3; // outward-facing unit normal
  dist: number; // dot(normal, pointOnPlane); inside iff dot(n, p) <= dist
}

export interface Brush {
  planes: Plane[];
  min: Vec3; // AABB bounds for broadphase
  max: Vec3;
}

export interface TraceResult {
  fraction: number; // 0..1 of the move completed
  endPos: Vec3;
  /**
   * Plane hit. Null until a brush is hit; read it only when fraction < 1.
   * It is the brush's own normal, or one shared by every box hit: copy it, do not write to it.
   */
  normal: Readonly<Vec3> | null;
  startSolid: boolean;
  allSolid: boolean;
  /** Contents of the brush that last wrote to the trace (a hit, or a start in solid); 0 if none did. */
  contents: number;
}
