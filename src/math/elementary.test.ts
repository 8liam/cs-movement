/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { cos, exp, sin } from './elementary';

const SOURCES = import.meta.glob<string>(['../**/*.ts', '!../**/*.test.ts'], { query: '?raw', import: 'default', eager: true });
/** Math functions whose last digits ECMAScript leaves to the engine. Math.sqrt is exact in all of them. */
const ENGINE_DEPENDENT = /Math\.(a?sinh?|a?cosh?|a?tanh?|atan2|exp|expm1|log\w*|pow|cbrt|hypot)\(|\*\*(?![/*])\s*[\w(-]/;

function worstError(ours: (x: number) => number, theirs: (x: number) => number, from: number, to: number): number {
  let worst = 0;
  const steps = 100_000;
  for (let i = 0; i <= steps; i++) {
    const x = from + ((to - from) * i) / steps;
    worst = Math.max(worst, Math.abs(ours(x) - theirs(x)));
  }
  return worst;
}

describe('sin and cos', () => {
  it('match Math.sin and Math.cos to the last digits, over many turns', () => {
    expect(worstError(sin, Math.sin, -100, 100)).toBeLessThan(4e-16);
    expect(worstError(cos, Math.cos, -100, 100)).toBeLessThan(4e-16);
    expect(worstError(sin, Math.sin, 1e5, 1e5 + 10)).toBeLessThan(4e-16);
  });

  it('give the usual values at quarter turns', () => {
    expect(sin(0)).toBe(0);
    expect(cos(0)).toBe(1);
    expect(sin(Math.PI / 2)).toBe(1);
    expect(cos(Math.PI)).toBe(-1);
    // Not exactly zero, as in Math.cos: pi/2 is no double.
    expect(cos(Math.PI / 2)).toBeCloseTo(6.123e-17, 19);
  });

  it('pass on what is not a number', () => {
    expect(sin(Number.NaN)).toBeNaN();
    expect(cos(Infinity)).toBeNaN();
  });
});

describe('exp', () => {
  it('matches Math.exp', () => {
    const relative = (x: number): number => exp(x) / Math.exp(x);
    expect(worstError(relative, () => 1, -700, 700)).toBeLessThan(2e-13);
    expect(worstError(exp, Math.exp, -40, 0)).toBeLessThan(4e-16);
  });

  it('ends in 0 and Infinity', () => {
    expect(exp(0)).toBe(1);
    expect(exp(-1e6)).toBe(0);
    expect(exp(-Infinity)).toBe(0);
    expect(exp(1e6)).toBe(Infinity);
  });
});

describe('the physics', () => {
  it('uses no Math function that differs between engines', () => {
    const files = Object.entries(SOURCES);
    expect(files.length).toBeGreaterThan(50);
    const found = files.flatMap(([file, source]) =>
      source
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line) && ENGINE_DEPENDENT.test(line))
        .map((line) => `${file}: ${line.trim()}`),
    );
    expect(found).toEqual([]);
  });
});
