// CGameMovement::CheckFalling + CCSGameMovement::OnLand: landing costs stamina
// in proportion to the fall speed and clears it, and nothing happens without
// ground or without a downward fall speed.

import { describe, expect, it } from 'vitest';
import { vec3 } from '../../math/vec3';
import { World } from '../../physics/World/World';
import { DEFAULT_SETTINGS } from '../../settings/Settings';
import { PlayerController } from '../PlayerController';
import { checkFalling } from './CheckFalling';

function player(fallVelocity: number, onGround: boolean): PlayerController {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.stamina.enabled = true;
  settings.viewPunch = true;
  const p = new PlayerController(new World(), settings, vec3());
  p.fallVelocity = fallVelocity;
  p.onGround = onGround;
  return p;
}

describe('checkFalling', () => {
  it('charges landCost * fall speed and clears the fall speed', () => {
    const p = player(400, true);
    checkFalling(p);
    expect(p.stamina).toBeCloseTo(0.05 * 400, 12);
    expect(p.fallVelocity).toBe(0);
    expect(p.landPunch).toBeCloseTo((400 - 250) * 0.012, 12);
  });

  it('caps the stamina and the view punch', () => {
    const p = player(3000, true);
    checkFalling(p);
    expect(p.stamina).toBe(80);
    expect(p.landPunch).toBe(10);
  });

  it('does nothing in the air', () => {
    const p = player(400, false);
    checkFalling(p);
    expect(p.stamina).toBe(0);
    expect(p.fallVelocity).toBe(400);
  });

  it('does nothing when the player was not falling', () => {
    const rising = player(-120, true);
    checkFalling(rising);
    expect(rising.stamina).toBe(0);
    expect(rising.fallVelocity).toBe(-120);
    expect(rising.landPunch).toBe(0);
  });

  it('a slow landing costs stamina but does not punch the view', () => {
    const p = player(200, true);
    checkFalling(p);
    expect(p.stamina).toBeCloseTo(10, 12);
    expect(p.landPunch).toBe(0);
  });
});
