/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
// Quake/Source-style collision: the world is a set of convex brushes (plane
// lists), and the player AABB is traced through them by Minkowski-expanding
// each brush's planes by the box extents, then clipping the movement segment
// (same scheme as Source's engine trace / Quake 2's CM_ClipBoxToBrush).
// Pure module — no Three.js imports — so it runs under Vitest in node.

import { type Vec3, vec3, clone, dot } from '../../math/vec3.js';
import {
  BOX_ALL_FACES,
  BOX_FACE,
  BOX_SIDES,
  CONTENTS_SOLID,
  DIST_EPSILON,
  ENTER_FRACTION_UNSET,
  FLT_MAX,
  HALF,
  RAY_EXTENT_SQ_MAX,
  SWEEP_BOUNDS_PAD,
  UP_NORMAL_Y,
} from './Collision.config.js';
import type { Brush, Plane, TraceResult } from './Collision.types.js';

export type { Plane, Brush, TraceResult } from './Collision.types.js';

// -- Brush construction -----------------------------------------------------

export function brushFromAABB(min: Vec3, max: Vec3): Brush {
  return {
    planes: [
      { normal: vec3(1, 0, 0), dist: max.x },
      { normal: vec3(-1, 0, 0), dist: -min.x },
      { normal: vec3(0, 1, 0), dist: max.y },
      { normal: vec3(0, -1, 0), dist: -min.y },
      { normal: vec3(0, 0, 1), dist: max.z },
      { normal: vec3(0, 0, -1), dist: -min.z },
    ],
    min: clone(min),
    max: clone(max),
  };
}

/**
 * Oriented box brush from a center, half-extents, and an orthonormal basis
 * (the box's local x/y/z axes in world space). Axis-aligned "bevel" planes
 * from the box's AABB corners are added, as Quake's compiler does, so the
 * plane-expansion trace stays correct near edges of rotated brushes.
 */
export function brushFromOrientedBox(center: Vec3, halfExtents: Vec3, ax: Vec3, ay: Vec3, az: Vec3): Brush {
  const axes: Array<[Vec3, number]> = [
    [ax, halfExtents.x],
    [ay, halfExtents.y],
    [az, halfExtents.z],
  ];

  const planes: Plane[] = [];
  for (const [a, h] of axes) {
    const d = dot(a, center);
    planes.push({ normal: clone(a), dist: d + h });
    planes.push({ normal: vec3(-a.x, -a.y, -a.z), dist: -(d - h) });
  }

  // AABB of the 8 corners.
  const min = vec3(Infinity, Infinity, Infinity);
  const max = vec3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < 8; i++) {
    const sx = i & 1 ? 1 : -1;
    const sy = i & 2 ? 1 : -1;
    const sz = i & 4 ? 1 : -1;
    const cx = center.x + sx * halfExtents.x * ax.x + sy * halfExtents.y * ay.x + sz * halfExtents.z * az.x;
    const cy = center.y + sx * halfExtents.x * ax.y + sy * halfExtents.y * ay.y + sz * halfExtents.z * az.y;
    const cz = center.z + sx * halfExtents.x * ax.z + sy * halfExtents.y * ay.z + sz * halfExtents.z * az.z;
    min.x = Math.min(min.x, cx); min.y = Math.min(min.y, cy); min.z = Math.min(min.z, cz);
    max.x = Math.max(max.x, cx); max.y = Math.max(max.y, cy); max.z = Math.max(max.z, cz);
  }

  // Bevel planes: the AABB's own faces. They contain the box entirely, so
  // they don't change the solid — but after Minkowski expansion they prevent
  // the box trace from snagging false corners on rotated brushes.
  const bevels: Plane[] = [
    { normal: vec3(1, 0, 0), dist: max.x },
    { normal: vec3(-1, 0, 0), dist: -min.x },
    { normal: vec3(0, 1, 0), dist: max.y },
    { normal: vec3(0, -1, 0), dist: -min.y },
    { normal: vec3(0, 0, 1), dist: max.z },
    { normal: vec3(0, 0, -1), dist: -min.z },
  ];
  // As vbsp's AddBrushBevels does, a bevel is left out only where the box
  // already has that exact axial side. A side a degree or two off the axis
  // still needs it: without it a hull past the corner of the box, clear of
  // its bounds, would pass every plane test and count as inside.
  for (const b of bevels) {
    const n = b.normal;
    if (!planes.some((p) => p.normal.x === n.x && p.normal.y === n.y && p.normal.z === n.z)) planes.push(b);
  }

  return { planes, min, max };
}

// -- Tracing ----------------------------------------------------------------
// A port of the March 2019 CS:GO engine trace for hull sweeps (engine/cmodel.cpp):
// CM_BoxTrace, CM_ClipBoxToBrush, IntersectRayWithBoxBrush, CM_TestBoxInBrush
// and CM_ComputeTraceEndpoints. Its rules, in short: a sweep only hits a face
// its end point reaches or passes; the hit stops DIST_EPSILON short of the
// face; a start that touches or overlaps a brush is "start solid"; and a
// trace that reaches fraction 0 is finished.
//
// The engine finds brushes by walking a BSP tree. This walks a list, so it
// reaches the same brushes, possibly in another order. Order only matters
// between brushes that tie.
//
// Sums over the three axes run z, x, y. That is Source's x, y, z (Source x is
// -z here, Source y is -x, Source z is y), which keeps every result equal to
// the engine's own arithmetic in double precision.

/** Minkowski expansion: how much a plane's dist grows for a box of mins/maxs. */
function planeOffset(n: Vec3, mins: Vec3, maxs: Vec3): number {
  return (
    (n.x > 0 ? mins.x : maxs.x) * n.x +
    (n.y > 0 ? mins.y : maxs.y) * n.y +
    (n.z > 0 ? mins.z : maxs.z) * n.z
  );
}

const AXIS_NEG_X = Object.freeze(vec3(-1, 0, 0));
const AXIS_POS_X = Object.freeze(vec3(1, 0, 0));
const AXIS_NEG_Y = Object.freeze(vec3(0, -1, 0));
const AXIS_POS_Y = Object.freeze(vec3(0, 1, 0));
const AXIS_NEG_Z = Object.freeze(vec3(0, 0, -1));
const AXIS_POS_Z = Object.freeze(vec3(0, 0, 1));

// The ray being traced (the engine's Ray_t and TraceInfo_t). One trace at a
// time: beginTrace fills it, the clip functions read it, endTrace closes it.
// Its numbers are fields of one object because V8 allocates on every write
// of a number to a module-level variable.
const ray = {
  // Hull centre at the start (m_Start) and at the end.
  startX: 0, startY: 0, startZ: 0,
  endX: 0, endY: 0, endZ: 0,
  deltaX: 0, deltaY: 0, deltaZ: 0,
  // 1 / delta, FLT_MAX where delta is 0.
  invX: 0, invY: 0, invZ: 0,
  // Hull half sizes (m_Extents).
  extX: 0, extY: 0, extZ: 0,
  // Hull centre back to its origin (m_StartOffset).
  offX: 0, offY: 0, offZ: 0,
  // fractionleftsolid: how far along the hull gets out of the brushes it started in.
  leftSolid: 0,
};
/** Broadphase bounds of the ray, as sweepBounds writes them. */
const rayBounds = new Float64Array(6);
let swept = false;
/** m_IsRay: a hull with no size. The engine treats a start in solid differently for these. */
let isPoint = false;

// The box brush being clipped (cboxbrush_t), filled by loadBox.
const box = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };

/**
 * The engine stores a brush whose six sides are all axis-aligned as a box
 * (mins and maxs) and traces it with different code from other brushes.
 */
function loadBox(brush: Brush): boolean {
  const planes = brush.planes;
  if (planes.length !== BOX_SIDES) return false;
  let seen = 0;
  for (let i = 0; i < BOX_SIDES; i++) {
    const p = planes[i];
    const n = p.normal;
    if (n.y === 0 && n.z === 0) {
      if (n.x === 1) { box.maxX = p.dist; seen |= BOX_FACE.maxX; }
      else if (n.x === -1) { box.minX = -p.dist; seen |= BOX_FACE.minX; }
      else return false;
    } else if (n.x === 0 && n.z === 0) {
      if (n.y === 1) { box.maxY = p.dist; seen |= BOX_FACE.maxY; }
      else if (n.y === -1) { box.minY = -p.dist; seen |= BOX_FACE.minY; }
      else return false;
    } else if (n.x === 0 && n.y === 0) {
      if (n.z === 1) { box.maxZ = p.dist; seen |= BOX_FACE.maxZ; }
      else if (n.z === -1) { box.minZ = -p.dist; seen |= BOX_FACE.minZ; }
      else return false;
    } else {
      return false;
    }
  }
  return seen === BOX_ALL_FACES;
}

/** A hull that starts in or against a brush and never gets out of it. */
function markAllSolid(contents: number, out: TraceResult): void {
  out.startSolid = true;
  out.allSolid = true;
  out.fraction = 0;
  out.contents = contents;
}

/** IntersectRayWithBoxBrush: a sweep against the loaded box brush. */
function sweepBoxBrush(contents: number, out: TraceResult): void {
  // The box grown by the hull, seen from the start of the sweep.
  let minX = box.minX - ray.startX - ray.extX, maxX = box.maxX - ray.startX + ray.extX;
  let minY = box.minY - ray.startY - ray.extY, maxY = box.maxY - ray.startY + ray.extY;
  let minZ = box.minZ - ray.startZ - ray.extZ, maxZ = box.maxZ - ray.startZ + ray.extZ;

  // Start and end both in front of the same side: no contact.
  const startOutMinX = 0 < minX, endOutMinX = ray.deltaX < minX;
  const startOutMaxX = 0 > maxX, endOutMaxX = ray.deltaX > maxX;
  if ((startOutMinX && endOutMinX) || (startOutMaxX && endOutMaxX)) return;
  const startOutMinY = 0 < minY, endOutMinY = ray.deltaY < minY;
  const startOutMaxY = 0 > maxY, endOutMaxY = ray.deltaY > maxY;
  if ((startOutMinY && endOutMinY) || (startOutMaxY && endOutMaxY)) return;
  const startOutMinZ = 0 < minZ, endOutMinZ = ray.deltaZ < minZ;
  const startOutMaxZ = 0 > maxZ, endOutMaxZ = ray.deltaZ > maxZ;
  if ((startOutMinZ && endOutMinZ) || (startOutMaxZ && endOutMaxZ)) return;

  // Only an axis on which the sweep crosses a side bounds the interval.
  const crossX = startOutMinX !== endOutMinX || startOutMaxX !== endOutMaxX;
  const crossY = startOutMinY !== endOutMinY || startOutMaxY !== endOutMaxY;
  const crossZ = startOutMinZ !== endOutMinZ || startOutMaxZ !== endOutMaxZ;

  // First with the exact box: is there any time at which the hull is in it?
  let lastIn = -FLT_MAX;
  let firstOut = FLT_MAX;
  if (crossX) {
    const a = minX * ray.invX, b = maxX * ray.invX;
    lastIn = a < b ? a : b;
    firstOut = a < b ? b : a;
  }
  if (crossY) {
    const a = minY * ray.invY, b = maxY * ray.invY;
    const near = a < b ? a : b, far = a < b ? b : a;
    if (near > lastIn) lastIn = near;
    if (far < firstOut) firstOut = far;
  }
  if (crossZ) {
    const a = minZ * ray.invZ, b = maxZ * ray.invZ;
    const near = a < b ? a : b, far = a < b ? b : a;
    if (near > lastIn) lastIn = near;
    if (far < firstOut) firstOut = far;
  }
  if (firstOut > 1) firstOut = 1;
  if (lastIn < 0) lastIn = 0;
  if (lastIn > firstOut) return;

  // Then again with the box grown by DIST_EPSILON, for the fractions.
  minX -= DIST_EPSILON; maxX += DIST_EPSILON;
  minY -= DIST_EPSILON; maxY += DIST_EPSILON;
  minZ -= DIST_EPSILON; maxZ += DIST_EPSILON;

  // The face entered last is the one hit. The engine compares its x, then y,
  // then z, and a tie goes to the later axis: z, x, y here.
  let enter = -FLT_MAX;
  let leave = FLT_MAX;
  let face: Readonly<Vec3> = AXIS_NEG_Z;
  if (crossZ) {
    const a = minZ * ray.invZ, b = maxZ * ray.invZ;
    enter = a < b ? a : b;
    leave = a < b ? b : a;
    if (b <= a) face = AXIS_POS_Z;
  }
  if (crossX) {
    const a = minX * ray.invX, b = maxX * ray.invX;
    const near = a < b ? a : b, far = a < b ? b : a;
    if (!(enter > near)) { enter = near; face = b <= a ? AXIS_POS_X : AXIS_NEG_X; }
    if (far < leave) leave = far;
  }
  if (crossY) {
    const a = minY * ray.invY, b = maxY * ray.invY;
    const near = a < b ? a : b, far = a < b ? b : a;
    if (!(enter > near)) { enter = near; face = a <= b ? AXIS_NEG_Y : AXIS_POS_Y; }
    if (far < leave) leave = far;
  }
  if (leave > 1) leave = 1;
  if (enter < 0) enter = 0;
  if (enter > leave) return;

  let startOut = startOutMinX || startOutMaxX || startOutMinY || startOutMaxY || startOutMinZ || startOutMaxZ;
  // A ray that reaches this brush before it is out of the ones it started
  // in has been in solid all the way: it starts in this one too.
  if (startOut && isPoint && ray.leftSolid > enter) startOut = false;
  if (!startOut) {
    out.startSolid = true;
    out.contents = contents;
    if (leave >= 1) {
      out.allSolid = true;
      out.fraction = 0;
    } else if (leave > ray.leftSolid) {
      ray.leftSolid = leave;
      // A hit recorded before the hull is out of this brush does not count.
      if (out.fraction <= leave) out.fraction = 1;
    }
    return;
  }
  if (enter < out.fraction) {
    out.fraction = enter;
    out.normal = face;
    out.contents = contents;
  }
}

/** CM_ClipBoxToBrush: a sweep against any other convex brush. */
function sweepBrush(brush: Brush, contents: number, out: TraceResult): void {
  const planes = brush.planes;
  let enter = ENTER_FRACTION_UNSET;
  let leave = 1;
  let lead: Plane | null = null;
  let startOut = false;
  let getOut = false;

  for (let i = 0; i < planes.length; i++) {
    const p = planes[i];
    const n = p.normal;
    // Push the plane out by the hull.
    const dist = p.dist + (Math.abs(n.z * ray.extZ) + Math.abs(n.x * ray.extX) + Math.abs(n.y * ray.extY));
    const d1 = ray.startZ * n.z + ray.startX * n.x + ray.startY * n.y - dist;
    const d2 = ray.endZ * n.z + ray.endX * n.x + ray.endY * n.y - dist;

    if (d1 > 0) {
      startOut = true;
      // Completely in front of this side: no contact with the brush.
      if (d2 > 0) return;
    } else {
      if (d2 <= 0) continue;
      getOut = true;
    }

    if (d1 > d2) {
      // Enters through this side. Closer than the epsilon already: fraction 0.
      let f = d1 - DIST_EPSILON;
      if (f < 0) f = 0;
      f /= d1 - d2;
      if (f > enter) {
        enter = f;
        lead = p;
      }
    } else {
      const f = (d1 + DIST_EPSILON) / (d1 - d2);
      if (f < leave) leave = f;
    }
  }

  // "we entered the brush *after* leaving the previous brush. Therefore,
  // we're still outside!" Only a ray carries this test, and it fails when
  // the ray enters before it is out of the brushes it started in.
  if (isPoint && startOut && ray.leftSolid - enter > 0) startOut = false;

  if (!startOut) {
    out.startSolid = true;
    out.contents = contents;
    if (!getOut) {
      out.allSolid = true;
      out.fraction = 0;
    } else if (leave !== 1 && leave > ray.leftSolid) {
      ray.leftSolid = leave;
      // A hit recorded before the hull is out of this brush does not count.
      if (out.fraction <= leave) out.fraction = 1;
    }
    return;
  }

  if (enter < leave && lead !== null && enter < out.fraction) {
    out.fraction = enter;
    out.normal = lead.normal;
    out.contents = contents;
  }
}

/** CM_TestBoxInBrush for a box brush: a hull that does not move. Touching counts. */
function testBoxBrush(contents: number, out: TraceResult): void {
  const minX = -ray.extX + ray.startX, maxX = ray.extX + ray.startX;
  const minY = -ray.extY + ray.startY, maxY = ray.extY + ray.startY;
  const minZ = -ray.extZ + ray.startZ, maxZ = ray.extZ + ray.startZ;
  if ((box.minX > minX ? box.minX : minX) > (box.maxX < maxX ? box.maxX : maxX)) return;
  if ((box.minY > minY ? box.minY : minY) > (box.maxY < maxY ? box.maxY : maxY)) return;
  if ((box.minZ > minZ ? box.minZ : minZ) > (box.maxZ < maxZ ? box.maxZ : maxZ)) return;
  markAllSolid(contents, out);
}

/** CM_TestBoxInBrush for any other brush. */
function testBrush(brush: Brush, contents: number, out: TraceResult): void {
  const planes = brush.planes;
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i];
    const n = p.normal;
    const ofsX = n.x < 0 ? ray.extX : -ray.extX;
    const ofsY = n.y < 0 ? ray.extY : -ray.extY;
    const ofsZ = n.z < 0 ? ray.extZ : -ray.extZ;
    const dist = p.dist - (ofsZ * n.z + ofsX * n.x + ofsY * n.y);
    if (ray.startZ * n.z + ray.startX * n.x + ray.startY * n.y - dist > 0) return;
  }
  markAllSolid(contents, out);
}

export function createTraceResult(): TraceResult {
  return { fraction: 1, endPos: vec3(), normal: null, startSolid: false, allSolid: false, contents: 0 };
}

/**
 * Opens a trace of the hull `mins`/`maxs` from `start` to `end` (Ray_t::Init
 * and CM_BoxTrace's setup). Follow it with one or more clipTraceTo* calls and
 * endTrace. A trace with `end` equal to `start` is a position test.
 */
export function beginTrace(start: Vec3, end: Vec3, mins: Vec3, maxs: Vec3, out: TraceResult): void {
  ray.deltaX = end.x - start.x;
  ray.deltaY = end.y - start.y;
  ray.deltaZ = end.z - start.z;
  swept = ray.deltaZ * ray.deltaZ + ray.deltaX * ray.deltaX + ray.deltaY * ray.deltaY !== 0;
  ray.extX = (maxs.x - mins.x) * HALF;
  ray.extY = (maxs.y - mins.y) * HALF;
  ray.extZ = (maxs.z - mins.z) * HALF;
  isPoint = ray.extZ * ray.extZ + ray.extX * ray.extX + ray.extY * ray.extY < RAY_EXTENT_SQ_MAX;
  // The engine traces the hull's centre and converts back at the end.
  const centreX = (mins.x + maxs.x) * HALF;
  const centreY = (mins.y + maxs.y) * HALF;
  const centreZ = (mins.z + maxs.z) * HALF;
  ray.startX = start.x + centreX;
  ray.startY = start.y + centreY;
  ray.startZ = start.z + centreZ;
  ray.offX = -centreX;
  ray.offY = -centreY;
  ray.offZ = -centreZ;
  ray.endX = ray.startX + ray.deltaX;
  ray.endY = ray.startY + ray.deltaY;
  ray.endZ = ray.startZ + ray.deltaZ;
  ray.invX = ray.deltaX !== 0 ? 1 / ray.deltaX : FLT_MAX;
  ray.invY = ray.deltaY !== 0 ? 1 / ray.deltaY : FLT_MAX;
  ray.invZ = ray.deltaZ !== 0 ? 1 / ray.deltaZ : FLT_MAX;
  ray.leftSolid = 0;

  sweepBounds(start, end, mins, maxs, rayBounds);

  out.fraction = 1;
  out.normal = null;
  out.startSolid = false;
  out.allSolid = false;
  out.contents = 0;
}

/** Clips the open trace against one brush, unless the broadphase bounds rule it out. */
function clipTraceToBrush(brush: Brush, contents: number, out: TraceResult): void {
  if (
    brush.min.x > rayBounds[3] || brush.max.x < rayBounds[0] ||
    brush.min.y > rayBounds[4] || brush.max.y < rayBounds[1] ||
    brush.min.z > rayBounds[5] || brush.max.z < rayBounds[2]
  ) {
    return;
  }
  if (loadBox(brush)) {
    if (swept) sweepBoxBrush(contents, out);
    else testBoxBrush(contents, out);
  } else if (swept) {
    sweepBrush(brush, contents, out);
  } else {
    testBrush(brush, contents, out);
  }
}

/**
 * Clips the open trace against every brush in the list, each of them having
 * `contents`. Stops at fraction 0, as CM_TraceToBrushList does: nothing
 * later can change a trace that cannot move.
 */
export function clipTraceToBrushes(brushes: readonly Brush[], contents: number, out: TraceResult): void {
  for (let i = 0; i < brushes.length; i++) {
    if (out.fraction === 0) return;
    clipTraceToBrush(brushes[i], contents, out);
  }
}

/**
 * Same, against `brushes[ids[0..count)]`: a candidate list from a spatial
 * index. `ids` must be ascending so ties fall the way the full list's do.
 */
export function clipTraceToCandidates(
  brushes: readonly Brush[],
  ids: Int32Array,
  count: number,
  contents: number,
  out: TraceResult,
): void {
  for (let i = 0; i < count; i++) {
    if (out.fraction === 0) return;
    clipTraceToBrush(brushes[ids[i]], contents, out);
  }
}

/** Closes the trace: CM_ComputeTraceEndpoints. */
export function endTrace(out: TraceResult): void {
  const x = ray.startX + ray.offX;
  const y = ray.startY + ray.offY;
  const z = ray.startZ + ray.offZ;
  if (out.fraction === 1) {
    out.endPos.x = x + ray.deltaX;
    out.endPos.y = y + ray.deltaY;
    out.endPos.z = z + ray.deltaZ;
  } else {
    out.endPos.x = x + ray.deltaX * out.fraction;
    out.endPos.y = y + ray.deltaY * out.fraction;
    out.endPos.z = z + ray.deltaZ * out.fraction;
  }
}

/** Padded AABB of a whole move, for the broadphase. Written into `out` as [minX, minY, minZ, maxX, maxY, maxZ]. */
export function sweepBounds(start: Vec3, end: Vec3, mins: Vec3, maxs: Vec3, out: Float64Array): void {
  out[0] = Math.min(start.x, end.x) + mins.x - SWEEP_BOUNDS_PAD;
  out[1] = Math.min(start.y, end.y) + mins.y - SWEEP_BOUNDS_PAD;
  out[2] = Math.min(start.z, end.z) + mins.z - SWEEP_BOUNDS_PAD;
  out[3] = Math.max(start.x, end.x) + maxs.x + SWEEP_BOUNDS_PAD;
  out[4] = Math.max(start.y, end.y) + maxs.y + SWEEP_BOUNDS_PAD;
  out[5] = Math.max(start.z, end.z) + maxs.z + SWEEP_BOUNDS_PAD;
}

/**
 * Trace a box through every brush, all of them solid. Pass `out` to reuse a
 * result object (allocation-free); the returned object is `out` in that case.
 */
export function traceBox(
  start: Vec3,
  end: Vec3,
  mins: Vec3,
  maxs: Vec3,
  brushes: readonly Brush[],
  out: TraceResult = createTraceResult(),
): TraceResult {
  beginTrace(start, end, mins, maxs, out);
  clipTraceToBrushes(brushes, CONTENTS_SOLID, out);
  endTrace(out);
  return out;
}

/**
 * True if a point is inside the (convex) volume, the way Source's
 * CM_PointContents answers it. A point on a face is inside, except on a face
 * that points straight up: Source picks the BSP leaf before it tests brushes,
 * and a point exactly on a splitting plane goes to the leaf in front of it
 * (CM_PointLeafnum_r: d < 0 is the back child). Node planes face the positive
 * axis, so the top of a water volume belongs to the air above it and the
 * bottom belongs to the water. Side faces count as inside here: which of
 * them Source keeps depends on how the map is turned around the up axis.
 */
export function pointInBrush(point: Vec3, brush: Brush): boolean {
  for (const p of brush.planes) {
    const d = dot(p.normal, point) - p.dist;
    if (d > 0 || (d === 0 && p.normal.y === UP_NORMAL_Y)) return false;
  }
  return true;
}

/** True if a box at `origin` overlaps the (convex) volume. */
export function boxInBrush(origin: Vec3, mins: Vec3, maxs: Vec3, brush: Brush): boolean {
  for (const p of brush.planes) {
    const dist = p.dist - planeOffset(p.normal, mins, maxs);
    if (dot(p.normal, origin) - dist > 0) return false;
  }
  return true;
}
