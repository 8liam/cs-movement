import { describe, expect, it } from 'vitest';
import { vec3, length } from '../../math/vec3';
import { DIST_EPSILON } from '../Collision/Collision.config';
import { clipVelocity } from './ClipVelocity';

const S = Math.SQRT1_2;

describe('clipVelocity', () => {
  it('removes exactly the into-plane component at overbounce 1.0', () => {
    const vel = vec3(100, -300, 0);
    clipVelocity(vel, vec3(0, 1, 0), 1.0);
    expect(vel.x).toBe(100);
    expect(vel.y).toBe(0);
  });

  it('pushes out by at least DIST_EPSILON when a residual into-plane component is left', () => {
    const vel = vec3(0, -0.01, 0);
    clipVelocity(vel, vec3(0, 1, 0), 0);
    // adjust = min(-0.01, -DIST_EPSILON) = -0.03125 -> y = -0.01 + 0.03125
    expect(vel.y).toBeCloseTo(0.02125, 6);
  });

  it('sums the dot products in Source order, which decides the epsilon push on a slanted plane', () => {
    // A 30 degree ramp turned 45 degrees. What is left along the normal after
    // the clip is a rounding residue, and its sign follows the order of the
    // sum, in either of the two dot products. Both cases match Valve's
    // compiled function bit for bit.
    const normal = vec3(0.35355339059327373, 0.8660254037844387, 0.35355339059327373);
    const along = (v: { x: number; y: number; z: number }) => v.x * normal.x + v.y * normal.y + v.z * normal.z;

    const pushed = vec3(-100, -100, 200);
    clipVelocity(pushed, normal, 1.0);
    expect(along(pushed)).toBeCloseTo(DIST_EPSILON, 9);

    const left = vec3(150, -150, 300);
    clipVelocity(left, normal, 1.0);
    expect(Math.abs(along(left))).toBeLessThan(1e-9);
  });

  it('preserves along-plane speed on a 45° surf ramp', () => {
    const vel = vec3(0, -500, 0);
    clipVelocity(vel, vec3(0, S, S), 1.0);
    expect(vel.y).toBeCloseTo(-250, 4);
    expect(vel.z).toBeCloseTo(250, 4);
    // |v| after = 500 * cos(45°): falling into a ramp converts downward
    // speed into along-ramp speed without loss.
    expect(length(vel)).toBeCloseTo(500 * S, 4);
  });
});
