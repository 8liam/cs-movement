/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: Apache-2.0
 */
import type { Vec3 } from '../../math/vec3.js';
import {
  beginTrace,
  clipTraceToBrushes,
  clipTraceToCandidates,
  createTraceResult,
  endTrace,
  pointInBrush,
  sweepBounds,
} from '../Collision/Collision.js';
import { CONTENTS_LADDER, CONTENTS_SOLID, CONTENTS_WATER } from '../Collision/Collision.config.js';
import type { Brush, TraceResult } from '../Collision/Collision.types.js';
import { GRID_MIN_BRUSHES } from '../SpatialGrid/SpatialGrid.config.js';
import { SpatialGrid } from '../SpatialGrid/SpatialGrid.js';

const LADDER_CONTENTS = CONTENTS_SOLID | CONTENTS_LADDER;

export class World {
  solids: Brush[] = [];
  /**
   * Ladder brushes (CONTENTS_LADDER). Solid to the player like any other
   * brush. A player whose hull is within reach of one and who moves toward
   * it climbs the face that was hit.
   */
  ladders: Brush[] = [];
  /** Water volumes (CONTENTS_WATER brushes). Never solid: they only decide where the player swims. */
  water: Brush[] = [];

  private grid: SpatialGrid | null = null;
  private gridBrushCount = -1;
  private readonly bounds = new Float64Array(6);
  private readonly positionTest = createTraceResult();

  /**
   * Drops the broadphase index. It is rebuilt automatically when `solids`
   * changes length; call this after editing an existing brush in place
   * (moving its min/max, or swapping an entry for another brush).
   */
  rebuildIndex(): void {
    this.grid = null;
    this.gridBrushCount = -1;
  }

  private index(): SpatialGrid | null {
    if (this.solids.length < GRID_MIN_BRUSHES) return null;
    if (this.grid === null || this.gridBrushCount !== this.solids.length) {
      this.grid = new SpatialGrid(this.solids);
      this.gridBrushCount = this.solids.length;
    }
    return this.grid;
  }

  /**
   * Sweeps a hull through the solids and the ladders. Pass `out` to reuse a
   * result object instead of allocating one.
   */
  trace(start: Vec3, end: Vec3, mins: Vec3, maxs: Vec3, out: TraceResult = createTraceResult()): TraceResult {
    beginTrace(start, end, mins, maxs, out);
    clipTraceToBrushes(this.ladders, LADDER_CONTENTS, out);
    if (out.fraction !== 0) {
      const grid = this.index();
      if (grid !== null) sweepBounds(start, end, mins, maxs, this.bounds);
      if (grid !== null && grid.query(this.bounds)) {
        clipTraceToCandidates(this.solids, grid.ids, grid.count, CONTENTS_SOLID, out);
      } else {
        clipTraceToBrushes(this.solids, CONTENTS_SOLID, out);
      }
    }
    endTrace(out);
    return out;
  }

  /**
   * Can a hull of mins/maxs exist at origin? A position test is a trace that
   * does not move: a hull that touches a brush is not free.
   */
  isPositionFree(origin: Vec3, mins: Vec3, maxs: Vec3): boolean {
    return !this.trace(origin, origin, mins, maxs, this.positionTest).startSolid;
  }

  /** GetPointContents(point, MASK_WATER): is the point inside any water volume? */
  isPointInWater(point: Vec3): boolean {
    const water = this.water;
    for (let i = 0; i < water.length; i++) {
      if (pointInBrush(point, water[i])) return true;
    }
    return false;
  }

  /**
   * GetPointContents(point). Inside a solid it is CONTENTS_SOLID alone,
   * whatever water or ladder brush overlaps it there: the engine answers with
   * the contents of the solid BSP leaf. Anywhere else, the bits of the water
   * and ladder brushes the point is in.
   */
  pointContents(point: Vec3): number {
    if (this.isPointInSolid(point)) return CONTENTS_SOLID;
    let contents = this.isPointInWater(point) ? CONTENTS_WATER : 0;
    const ladders = this.ladders;
    for (let i = 0; i < ladders.length; i++) {
      if (pointInBrush(point, ladders[i])) {
        contents |= LADDER_CONTENTS;
        break;
      }
    }
    return contents;
  }

  private isPointInSolid(point: Vec3): boolean {
    const solids = this.solids;
    const grid = this.index();
    if (grid !== null) {
      const bounds = this.bounds;
      bounds[0] = bounds[3] = point.x;
      bounds[1] = bounds[4] = point.y;
      bounds[2] = bounds[5] = point.z;
      if (grid.query(bounds)) {
        for (let i = 0; i < grid.count; i++) {
          if (pointInBrush(point, solids[grid.ids[i]])) return true;
        }
        return false;
      }
    }
    for (let i = 0; i < solids.length; i++) {
      if (pointInBrush(point, solids[i])) return true;
    }
    return false;
  }
}
