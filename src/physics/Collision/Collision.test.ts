import { describe, expect, it } from 'vitest';
import { vec3 } from '../../math/vec3';
import {
  beginTrace,
  boxInBrush,
  brushFromAABB,
  brushFromOrientedBox,
  clipTraceToBrushes,
  createTraceResult,
  endTrace,
  pointInBrush,
  traceBox,
} from './Collision';
import { CONTENTS_SOLID, DIST_EPSILON } from './Collision.config';
import type { Brush } from './Collision.types';

// Player-sized hull: origin at the feet.
const MINS = vec3(-16, 0, -16);
const MAXS = vec3(16, 72, 16);
const S = Math.SQRT1_2;

describe('traceBox vs AABB brushes', () => {
  const floor = brushFromAABB(vec3(-100, -16, -100), vec3(100, 0, 100));

  it('lands a falling hull on a floor', () => {
    const tr = traceBox(vec3(0, 50, 0), vec3(0, -50, 0), MINS, MAXS, [floor]);
    expect(tr.fraction).toBeGreaterThan(0.49);
    expect(tr.fraction).toBeLessThan(0.5);
    expect(tr.normal!.y).toBe(1);
    // Feet rest at the floor top (plus the trace epsilon).
    expect(tr.endPos.y).toBeGreaterThanOrEqual(0);
    expect(tr.endPos.y).toBeLessThan(0.1);
  });

  it('stops a hull half-width away from a wall', () => {
    const wall = brushFromAABB(vec3(32, 0, -100), vec3(64, 128, 100));
    const tr = traceBox(vec3(0, 10, 0), vec3(64, 10, 0), MINS, MAXS, [wall]);
    expect(tr.normal!.x).toBe(-1);
    // Wall face at x=32, hull half-width 16 => origin stops near x=16.
    expect(tr.endPos.x).toBeGreaterThan(15.8);
    expect(tr.endPos.x).toBeLessThanOrEqual(16);
  });

  it('flags startSolid when beginning inside geometry', () => {
    const tr = traceBox(vec3(0, -8, 0), vec3(0, 20, 0), MINS, MAXS, [floor]);
    expect(tr.startSolid).toBe(true);
    // The overlapped brush doesn't block the move; escaping an in-solid
    // start is the mover's job (PlayerController.checkStuck).
    expect(tr.fraction).toBe(1);
  });

  it('misses geometry outside the path', () => {
    const tr = traceBox(vec3(0, 200, 0), vec3(50, 200, 0), MINS, MAXS, [floor]);
    expect(tr.fraction).toBe(1);
    expect(tr.normal).toBeNull();
  });
});

describe('traceBox vs oriented (ramp) brushes', () => {
  // 45° ramp: local y-axis (surface normal) tilted toward -z, up-slope +z.
  const ramp = brushFromOrientedBox(
    vec3(0, 0, 0),
    vec3(50, 8, 100),
    vec3(1, 0, 0),
    vec3(0, S, -S),
    vec3(0, S, S),
  );

  it('hits the sloped face with the tilted normal', () => {
    const tr = traceBox(vec3(0, 100, 0), vec3(0, -50, 0), MINS, MAXS, [ramp]);
    expect(tr.fraction).toBeLessThan(1);
    expect(tr.normal!.y).toBeCloseTo(S, 4);
    expect(tr.normal!.z).toBeCloseTo(-S, 4);
    // Expanded plane: support corner (z=+16) touches where the surface is
    // higher, so the origin rests at y ≈ 16 + 8/cos45 ≈ 27.3.
    expect(tr.endPos.y).toBeCloseTo(27.3, 0);
  });

  it('added axis bevels keep corner hits sane', () => {
    // Falling well past the high edge should still be stopped by the brush
    // (via the AABB bevel plane), not tunnel through.
    const tr = traceBox(vec3(0, 150, 60), vec3(0, 0, 60), MINS, MAXS, [ramp]);
    expect(tr.fraction).toBeLessThan(1);
  });
});

describe('boxInBrush', () => {
  const volume = brushFromAABB(vec3(0, 0, 0), vec3(48, 200, 40));

  it('detects overlap including hull extents', () => {
    expect(boxInBrush(vec3(24, 50, 20), MINS, MAXS, volume)).toBe(true);
    // 10 units outside on x, but the 16-unit half-width still overlaps.
    expect(boxInBrush(vec3(-10, 50, 20), MINS, MAXS, volume)).toBe(true);
    expect(boxInBrush(vec3(-20, 50, 20), MINS, MAXS, volume)).toBe(false);
  });
});

describe('pointInBrush', () => {
  const brush = brushFromAABB(vec3(-10, 0, -10), vec3(10, 20, 10));

  it('is true inside and false outside', () => {
    expect(pointInBrush(vec3(0, 10, 0), brush)).toBe(true);
    expect(pointInBrush(vec3(0, 20.001, 0), brush)).toBe(false);
    expect(pointInBrush(vec3(10.001, 10, 0), brush)).toBe(false);
  });

  it('counts the bottom and side faces, edges and corners as inside', () => {
    expect(pointInBrush(vec3(0, 0, 0), brush)).toBe(true);
    expect(pointInBrush(vec3(10, 10, 0), brush)).toBe(true);
    expect(pointInBrush(vec3(-10, 0, -10), brush)).toBe(true);
    expect(pointInBrush(vec3(10, 19.999, 10), brush)).toBe(true);
  });

  it('counts the top face as outside (Source puts a point on a node plane in the leaf above)', () => {
    expect(pointInBrush(vec3(0, 20, 0), brush)).toBe(false);
    expect(pointInBrush(vec3(10, 20, 0), brush)).toBe(false);
    expect(pointInBrush(vec3(0, 19.999, 0), brush)).toBe(true);
  });

  it('a tilted top face still counts as inside', () => {
    const tilted = {
      planes: [
        { normal: vec3(0, 0.6, 0.8), dist: 0 },
        { normal: vec3(0, -1, 0), dist: 10 },
        { normal: vec3(0, 0, -1), dist: 10 },
        { normal: vec3(1, 0, 0), dist: 10 },
        { normal: vec3(-1, 0, 0), dist: 10 },
      ],
      min: vec3(-10, -10, -10),
      max: vec3(10, 10, 10),
    };
    expect(pointInBrush(vec3(0, 0, 0), tilted)).toBe(true);
  });
});

// The rules of the CS:GO engine trace (engine/cmodel.cpp), for both kinds of
// brush: a box (six axis-aligned sides, IntersectRayWithBoxBrush) and any
// other convex brush (CM_ClipBoxToBrush).
describe('engine trace rules', () => {
  // West face at x 32: a hull at origin x 16 touches it.
  const box = brushFromAABB(vec3(32, 0, -100), vec3(64, 128, 100));
  /** The same solid with a seventh, redundant side, which takes it off the box path. */
  const general: Brush = { ...box, planes: [...box.planes, { normal: vec3(Math.SQRT1_2, 0, Math.SQRT1_2), dist: 1000 }] };
  const TOUCHING_X = 16;
  const at = (x: number) => vec3(x, 10, 0);

  for (const [name, wall] of [['box brush', box], ['general brush', general]] as const) {
    describe(name, () => {
      it('a sweep hits only a face its end reaches or passes', () => {
        const short = traceBox(at(0), at(TOUCHING_X - 0.001), MINS, MAXS, [wall]);
        expect(short.fraction).toBe(1);
        expect(short.endPos.x).toBe(TOUCHING_X - 0.001); // closer to the face than a hit would leave it
        expect(short.normal).toBeNull();
        expect(traceBox(at(0), at(TOUCHING_X), MINS, MAXS, [wall]).fraction).toBeLessThan(1);
      });

      it('a hit stops DIST_EPSILON short of the face', () => {
        const tr = traceBox(at(0), at(64), MINS, MAXS, [wall]);
        expect(tr.endPos.x).toBe(TOUCHING_X - DIST_EPSILON);
        expect(tr.normal).toEqual(vec3(-1, 0, 0));
        expect(tr.contents).toBe(CONTENTS_SOLID);
        expect(tr.startSolid).toBe(false);
      });

      it('a start already inside that epsilon is a hit at fraction 0, not a start in solid', () => {
        const tr = traceBox(at(TOUCHING_X - 0.01), at(64), MINS, MAXS, [wall]);
        expect(tr.fraction).toBe(0);
        expect(tr.startSolid).toBe(false);
        expect(tr.normal).toEqual(vec3(-1, 0, 0));
        expect(tr.endPos.x).toBe(TOUCHING_X - 0.01);
      });

      it('a hull that starts touching a face starts in solid', () => {
        const away = traceBox(at(TOUCHING_X), at(0), MINS, MAXS, [wall]);
        expect(away.startSolid).toBe(true);
        expect(away.allSolid).toBe(false);
        expect(away.fraction).toBe(1); // it gets out
        const into = traceBox(at(TOUCHING_X), at(40), MINS, MAXS, [wall]);
        expect(into.allSolid).toBe(true);
        expect(into.fraction).toBe(0);
        expect(into.endPos.x).toBe(TOUCHING_X);
      });

      it('a position test (no movement) counts touching as solid', () => {
        const touching = traceBox(at(TOUCHING_X), at(TOUCHING_X), MINS, MAXS, [wall]);
        expect(touching.startSolid).toBe(true);
        expect(touching.allSolid).toBe(true);
        expect(touching.fraction).toBe(0);
        expect(touching.contents).toBe(CONTENTS_SOLID);
        const clear = traceBox(at(TOUCHING_X - DIST_EPSILON), at(TOUCHING_X - DIST_EPSILON), MINS, MAXS, [wall]);
        expect(clear.startSolid).toBe(false);
        expect(clear.fraction).toBe(1);
        expect(clear.contents).toBe(0);
      });

      it('passing an edge without touching it is a miss, however close', () => {
        // Diagonally past the vertical edge at x 32, z -100, clear of it by 0.014.
        const tr = traceBox(vec3(0, 10, -100.02), vec3(40, 10, -140.02), MINS, MAXS, [wall]);
        expect(tr.fraction).toBe(1);
        expect(tr.normal).toBeNull();
        expect(tr.startSolid).toBe(false);
      });

      it('sliding along a face at the epsilon distance is not a hit', () => {
        const tr = traceBox(vec3(TOUCHING_X - DIST_EPSILON, 10, -50), vec3(TOUCHING_X - DIST_EPSILON, 10, 50), MINS, MAXS, [wall]);
        expect(tr.fraction).toBe(1);
        expect(tr.startSolid).toBe(false);
      });
    });
  }

  it('the normal of a box hit is shared and cannot be written to', () => {
    const tr = traceBox(at(0), at(64), MINS, MAXS, [box]);
    expect(Object.isFrozen(tr.normal)).toBe(true);
  });

  it('once a trace cannot move, further clip calls leave it alone', () => {
    // The hull starts inside both brushes. It never gets out of the first; it would get out of the second.
    const around = brushFromAABB(vec3(-100, -100, -100), vec3(100, 200, 100));
    const slab = brushFromAABB(vec3(-100, -100, -100), vec3(20, 200, 100));
    const start = vec3(0, 10, 0);
    const out = createTraceResult();
    beginTrace(start, vec3(60, 10, 0), MINS, MAXS, out);
    clipTraceToBrushes([around], CONTENTS_SOLID, out);
    clipTraceToBrushes([slab], CONTENTS_SOLID, out);
    endTrace(out);
    expect(out.allSolid).toBe(true);
    expect(out.fraction).toBe(0);
    expect(out.endPos).toEqual(start);
  });

  it('a box corner hit goes to the later axis on a tie (Source x, y, z: here z, x, y)', () => {
    // A diagonal sweep that reaches the x face and the y (top) face at the same time.
    const block = brushFromAABB(vec3(32, -64, -100), vec3(64, 0, 100));
    const tr = traceBox(vec3(0, 16, 0), vec3(32, -16, 0), MINS, MAXS, [block]);
    expect(tr.fraction).toBeLessThan(1);
    expect(tr.normal).toEqual(vec3(0, 1, 0));
  });

  it('a trace that reaches fraction 0 is finished: later brushes are not consulted', () => {
    const inside = brushFromAABB(vec3(-50, -50, -50), vec3(50, 150, 50));
    const tr = traceBox(at(0), at(64), MINS, MAXS, [inside, box]);
    expect(tr.allSolid).toBe(true);
    expect(tr.normal).toBeNull();
  });

  it('a hit recorded before the hull is out of a brush it started in is dropped', () => {
    // Starts inside `pad` and leaves it at about 0.52; `box` is hit at about 0.25.
    const pad = brushFromAABB(vec3(-20, 0, -20), vec3(17, 20, 20));
    const hitFirst = traceBox(at(0), at(64), MINS, MAXS, [box, pad]);
    expect(hitFirst.startSolid).toBe(true);
    expect(hitFirst.fraction).toBe(1);
    // The engine's result depends on brush order here: seen the other way round, the hit stands.
    const solidFirst = traceBox(at(0), at(64), MINS, MAXS, [pad, box]);
    expect(solidFirst.startSolid).toBe(true);
    expect(solidFirst.endPos.x).toBe(TOUCHING_X - DIST_EPSILON);
  });

  // Ray_t::Init calls a hull of zero size a ray, and the engine keeps track of
  // where a ray gets out of the solid it started in (fractionleftsolid).
  describe('a ray (a hull of zero size)', () => {
    const POINT = vec3();
    const from = vec3(5, 5, 5);
    const to = vec3(30, 5, 5);
    const first = brushFromAABB(vec3(0, 0, 0), vec3(10, 10, 10));
    const overlapping = brushFromAABB(vec3(9, 0, 0), vec3(20, 10, 10));
    const apart = brushFromAABB(vec3(12, 0, 0), vec3(22, 10, 10));
    const withExtraSide = (b: Brush): Brush => ({ ...b, planes: [...b.planes, { normal: vec3(S, 0, S), dist: 1000 }] });
    const kinds = [
      ['box brush', (b: Brush): Brush => b],
      ['general brush', withExtraSide],
    ] as const;

    for (const [name, make] of kinds) {
      it(`${name}: a brush entered before the ray is out of the one it started in is the same solid`, () => {
        const tr = traceBox(from, to, POINT, POINT, [make(first), make(overlapping)]);
        expect(tr.startSolid).toBe(true);
        expect(tr.allSolid).toBe(false);
        expect(tr.fraction).toBe(1);
      });

      it(`${name}: a brush entered after that is hit`, () => {
        const tr = traceBox(from, to, POINT, POINT, [make(first), make(apart)]);
        expect(tr.startSolid).toBe(true);
        expect(tr.endPos.x).toBeCloseTo(12 - DIST_EPSILON, 9);
      });
    }

    it('a hull, however small, is stopped by the overlapping brush', () => {
      const tr = traceBox(from, to, vec3(-0.5, -0.5, -0.5), vec3(0.5, 0.5, 0.5), [first, overlapping]);
      expect(tr.startSolid).toBe(true);
      expect(tr.endPos.x).toBeCloseTo(9 - 0.5 - DIST_EPSILON, 9);
    });
  });

  it('a box turned a degree or two off the axes still gets its axis bevels', () => {
    const a = (2 * Math.PI) / 180;
    const turned = brushFromOrientedBox(
      vec3(0, 0, 0),
      vec3(50, 10, 50),
      vec3(Math.cos(a), 0, Math.sin(a)),
      vec3(0, 1, 0),
      vec3(-Math.sin(a), 0, Math.cos(a)),
    );
    expect(turned.planes.some((p) => p.normal.x === 1 && p.dist === turned.max.x)).toBe(true);
    // Half a unit clear of the brush's bounds, level with its corner. No side
    // of the box separates the hull from it there: only the bevel does.
    const spot = vec3(turned.max.x + 16.5, 0, -55);
    const tr = traceBox(spot, spot, vec3(-16, -5, -16), vec3(16, 5, 16), [turned]);
    expect(tr.startSolid).toBe(false);
    const sides: Brush = { ...turned, planes: turned.planes.slice(0, 6) };
    expect(traceBox(spot, spot, vec3(-16, -5, -16), vec3(16, 5, 16), [sides]).startSolid).toBe(true);
  });

  it('a slanted face is hit at the epsilon distance along its normal', () => {
    const ramp = brushFromOrientedBox(vec3(0, 0, 0), vec3(50, 8, 100), vec3(1, 0, 0), vec3(0, S, -S), vec3(0, S, S));
    const tr = traceBox(vec3(0, 100, 0), vec3(0, -50, 0), MINS, MAXS, [ramp]);
    const n = tr.normal;
    if (n === null) throw new Error('the sweep should hit the ramp');
    // Distance from the hull's support corner (z +16, at the feet) to the face plane.
    const d = tr.endPos.y * n.y + (tr.endPos.z + 16) * n.z - 8;
    expect(d).toBeCloseTo(DIST_EPSILON, 12);
  });
});
