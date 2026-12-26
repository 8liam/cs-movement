// Ladders as CS:GO has them: solid CONTENTS_LADDER brushes found by a short
// hull trace. Covers the grab (2 units along the wish direction), staying on
// (10 units into the face), climb speeds and fastclimb, the jump push and its
// grace period, the ground at the foot, topping out, and the ledge catch.

import { describe, expect, it } from 'vitest';
import { GRAVITY } from '../../constants';
import { vec3 } from '../../math/vec3';
import { World } from '../../physics/World/World';
import { brushFromAABB, brushFromOrientedBox } from '../../physics/Collision/Collision';
import { DIST_EPSILON } from '../../physics/Collision/Collision.config';
import { PlayerController } from '../PlayerController';
import {
  LADDER_DISTANCE,
  LADDER_DISTANCE_ATTACHED,
  LADDER_EDGE_GRAB_HEIGHT_DELTA,
  LADDER_EDGE_MAX_FALL_SPEED,
  LADDER_IGNORE_JUMP_TIME,
  LADDER_JUMP_OFF_SPEED,
  LADDER_SCALE_SPEED,
  LADDER_SLOW_CLIMB_MODIFIER,
  LADDER_SPEED,
} from './Ladder.config';
import { ladderMove } from './Ladder';
import { JUMP_VELOCITY } from '../Jump/Jump.config';
import { DEFAULT_SETTINGS } from '../../settings/Settings';
import type { Settings } from '../../settings/Settings';

const DT = 1 / 128;
const FLOOR_Y = DIST_EPSILON;
const HULL_HALF_WIDTH = 16;
/** The ladder's climbable face. The wall behind it starts at x 100. */
const FACE_X = 96;
/** Faces +x, straight into the ladder. */
const YAW_INTO_LADDER = -90;
const CLIMB = LADDER_SPEED * LADDER_SCALE_SPEED;

function makeSettings(): Settings {
  return structuredClone(DEFAULT_SETTINGS);
}

/** Origin x of a hull whose side is `gap` units short of the ladder face. */
function xAtGap(gap: number): number {
  return FACE_X - HULL_HALF_WIDTH - gap;
}

/** Wall at x 100 with a ladder brush on its west face, 4 units thick. */
function ladderWorld(): World {
  const world = new World();
  world.solids.push(brushFromAABB(vec3(-512, -64, -512), vec3(512, 0, 512))); // floor
  world.solids.push(brushFromAABB(vec3(100, 0, -200), vec3(164, 600, 200))); // wall
  world.ladders.push(brushFromAABB(vec3(FACE_X, 0, -24), vec3(100, 600, 24)));
  return world;
}

/** A player 1 unit from the ladder face, looking at it, at height y. */
function nearLadder(y: number, settings = makeSettings(), world = ladderWorld()): PlayerController {
  const player = new PlayerController(world, settings, vec3(xAtGap(1), y, 0));
  player.yaw = YAW_INTO_LADDER;
  player.pitch = 0;
  return player;
}

/** The same player after one tick of holding forward: on the ladder. */
function climber(y: number, settings = makeSettings(), world = ladderWorld()): PlayerController {
  const player = nearLadder(y, settings, world);
  player.input.forward = true;
  player.tick(DT);
  return player;
}

describe('grabbing a ladder', () => {
  it('grabs when the hull is within 2 units of the face along the move direction', () => {
    const player = climber(100);
    expect(player.onLadder).toBe(true);
    expect(player.ladderNormal).toEqual(vec3(-1, 0, 0));
  });

  it('the reach is exactly 2 units: the trace has to get to the face', () => {
    expect(LADDER_DISTANCE).toBe(2);
    for (const [gap, grabs] of [[1.9, true], [2.1, false]] as const) {
      const player = nearLadder(100);
      player.origin.x = xAtGap(gap);
      player.input.forward = true;
      player.tick(DT);
      expect(player.onLadder).toBe(grabs);
    }
  });

  it('the reach is 2 units along the wish direction with two keys held too', () => {
    // Forward plus strafe is a diagonal: 2 units along it is 1.41 toward the face.
    for (const [gap, grabs] of [[1.3, true], [1.5, false]] as const) {
      const player = nearLadder(100);
      player.origin.x = xAtGap(gap);
      player.input.forward = true;
      player.input.right = true;
      player.tick(DT);
      expect(player.onLadder).toBe(grabs);
    }
  });

  it('needs a movement key: a player drifting against the ladder is not on it', () => {
    const player = nearLadder(100);
    player.velocity.x = 300;
    for (let i = 0; i < 4; i++) player.tick(DT);
    expect(player.origin.x).toBeCloseTo(xAtGap(DIST_EPSILON), 9); // stopped by the solid brush
    expect(player.onLadder).toBe(false);
  });

  it('does not grab when the keys move away from or along the face', () => {
    for (const key of ['back', 'left', 'right'] as const) {
      const player = nearLadder(100);
      player.input[key] = true;
      player.tick(DT);
      expect(player.onLadder).toBe(false);
    }
  });

  it('backing into a ladder grabs it too', () => {
    const player = nearLadder(100);
    player.yaw = YAW_INTO_LADDER + 180;
    player.input.back = true;
    player.tick(DT);
    expect(player.onLadder).toBe(true);
  });

  it('the top face of a ladder brush is not climbable', () => {
    const world = new World();
    world.ladders.push(brushFromAABB(vec3(-40, 0, -40), vec3(40, 100, 40)));
    const player = new PlayerController(world, makeSettings(), vec3(0, 101, 0));
    player.pitch = -80; // looking down, so forward points into the top face
    player.input.forward = true;
    for (let i = 0; i < 16; i++) {
      player.tick(DT);
      expect(player.onLadder).toBe(false);
    }
    expect(player.onGround).toBe(true);
    expect(player.origin.y).toBeCloseTo(100 + DIST_EPSILON, 9);
  });

  it('takes the climb direction from the face that was hit, whatever its angle', () => {
    // A ladder post turned 30 degrees about the up axis.
    const a = Math.PI / 6;
    const world = new World();
    world.solids.push(brushFromAABB(vec3(-512, -64, -512), vec3(512, 0, 512)));
    world.ladders.push(
      brushFromOrientedBox(vec3(0, 200, 0), vec3(20, 200, 20), vec3(Math.cos(a), 0, Math.sin(a)), vec3(0, 1, 0), vec3(-Math.sin(a), 0, Math.cos(a))),
    );
    // The face whose normal is (-cos a, 0, -sin a), approached head on.
    const n = vec3(-Math.cos(a), 0, -Math.sin(a));
    const reach = 20 + HULL_HALF_WIDTH * (Math.cos(a) + Math.sin(a)) + 1;
    const player = new PlayerController(world, makeSettings(), vec3(n.x * reach, 100, n.z * reach));
    player.yaw = (Math.atan2(n.x, n.z) * 180) / Math.PI; // forward is -n
    player.input.forward = true;
    player.tick(DT);
    expect(player.onLadder).toBe(true);
    expect(player.ladderNormal.x).toBeCloseTo(n.x, 12);
    expect(player.ladderNormal.z).toBeCloseTo(n.z, 12);
    expect(player.velocity.y).toBeCloseTo(CLIMB, 9);
  });
});

describe('staying on a ladder', () => {
  const REST_Y = 100;

  /** A climber at rest, put `gap` units off the face with no keys held, one tick later. */
  function climberAtGap(gap: number): PlayerController {
    const player = climber(REST_Y);
    player.input.forward = false;
    player.tick(DT);
    player.origin.x = xAtGap(gap);
    player.origin.y = REST_Y;
    player.tick(DT);
    return player;
  }

  it('holds on with no keys while the face is within 10 units', () => {
    expect(LADDER_DISTANCE_ATTACHED).toBe(10);
    const player = climberAtGap(9.9);
    expect(player.onLadder).toBe(true);
    expect(player.velocity).toEqual(vec3(0, 0, 0));
    expect(player.origin.y).toBe(REST_Y);
  });

  it('lets go beyond that and falls', () => {
    const player = climberAtGap(10.1);
    expect(player.onLadder).toBe(false);
    expect(player.velocity.y).toBeCloseTo(-GRAVITY * DT, 9);
  });

  it('has no regrip delay: a player who just jumped off grabs again at once', () => {
    const player = climber(100);
    for (let t = 0; t < LADDER_IGNORE_JUMP_TIME; t += DT) player.tick(DT);
    player.input.jump = true;
    player.tick(DT);
    expect(player.onLadder).toBe(false);
    player.input.jump = false;
    player.origin.x = xAtGap(1);
    player.tick(DT);
    expect(player.onLadder).toBe(true);
  });
});

describe('climbing', () => {
  function climbed(input: Partial<PlayerController['input']>, yaw = YAW_INTO_LADDER, ticks = 128): number {
    const player = nearLadder(5);
    player.yaw = yaw;
    player.input.forward = true;
    Object.assign(player.input, input);
    for (let i = 0; i < ticks; i++) player.tick(DT);
    return player.origin.y - 5;
  }

  it('climbs at 200 * 0.78 u/s holding forward into the ladder', () => {
    expect(climbed({})).toBeCloseTo(CLIMB, 6);
  });

  it('fastclimbs about 1.41 times faster with diagonal aim and forward plus strafe', () => {
    // yaw -45: both forward and strafe right point 45 degrees into the wall.
    const fast = climbed({ right: true }, -45);
    expect(fast).toBeGreaterThan(CLIMB * 1.4);
    expect(fast).toBeLessThan(CLIMB * 1.42);
  });

  it('holding walk or duck climbs at 0.34 of that', () => {
    expect(climbed({ walk: true })).toBeCloseTo(CLIMB * LADDER_SLOW_CLIMB_MODIFIER, 6);
    const ducking = climber(100);
    ducking.input.duck = true;
    ducking.tick(DT);
    expect(ducking.velocity.y).toBeCloseTo(CLIMB * LADDER_SLOW_CLIMB_MODIFIER, 9);
  });

  it('looking down and pressing forward descends', () => {
    const player = climber(200);
    player.pitch = -60;
    player.tick(DT);
    expect(player.velocity.y).toBeLessThan(0);
    expect(player.onLadder).toBe(true);
  });

  it('stops dead with no keys', () => {
    const player = climber(200);
    player.input.forward = false;
    player.tick(DT);
    expect(player.velocity).toEqual(vec3(0, 0, 0));
  });
});

describe('settings.ladderScaleSpeed', () => {
  const UNSCALED = 1;

  function withScale(ladderScaleSpeed: number): Settings {
    return { ...makeSettings(), ladderScaleSpeed };
  }

  /** Settings saved or built before the field existed. */
  function withoutScale(): Settings {
    const settings = makeSettings();
    delete settings.ladderScaleSpeed;
    return settings;
  }

  it('defaults to 0.78, and an absent value climbs exactly the same', () => {
    expect(LADDER_SCALE_SPEED).toBe(0.78);
    expect(DEFAULT_SETTINGS.ladderScaleSpeed).toBe(LADDER_SCALE_SPEED);
    const byDefault = climber(100);
    const absent = climber(100, withoutScale());
    expect(byDefault.velocity.y).toBe(LADDER_SPEED * 0.78);
    for (let i = 0; i < 128; i++) {
      for (const player of [byDefault, absent]) {
        player.pitch = i / 4;
        player.input.right = i % 3 === 0;
        player.input.walk = i % 5 === 0;
        player.tick(DT);
      }
      expect(absent.velocity).toEqual(byDefault.velocity);
      expect(absent.origin).toEqual(byDefault.origin);
    }
  });

  it.each([64, 128])('at 1 climbs straight up at 200 u/s at %i ticks', (tickRate) => {
    const player = nearLadder(5, withScale(UNSCALED));
    player.input.forward = true;
    for (let i = 0; i < tickRate; i++) {
      player.tick(1 / tickRate);
      expect(player.velocity.y).toBeCloseTo(200, 9);
    }
    expect(player.origin.y - 5).toBeCloseTo(200, 6);
  });

  it('is read live', () => {
    const settings = makeSettings();
    const player = climber(100, settings);
    settings.ladderScaleSpeed = UNSCALED;
    player.tick(DT);
    expect(player.velocity.y).toBeCloseTo(LADDER_SPEED, 9);
  });

  it('follows the cvar limits: above 1 is 1, and 0 or less does not scale', () => {
    for (const ladderScaleSpeed of [1.5, 0, -1]) {
      expect(climber(100, withScale(ladderScaleSpeed)).velocity.y).toBe(LADDER_SPEED);
    }
  });

  it('scales the slow climb too', () => {
    for (const key of ['walk', 'duck'] as const) {
      const player = climber(100, withScale(UNSCALED));
      player.input[key] = true;
      player.tick(DT);
      expect(player.velocity.y).toBeCloseTo(LADDER_SPEED * LADDER_SLOW_CLIMB_MODIFIER, 9);
    }
  });

  it('leaves the jump off the ladder alone', () => {
    const [stock, unscaled] = [makeSettings(), withScale(UNSCALED)].map((settings) => {
      const player = climber(100, settings);
      for (let t = 0; t < LADDER_IGNORE_JUMP_TIME; t += DT) player.tick(DT);
      player.input.jump = true;
      player.tick(DT);
      expect(player.onLadder).toBe(false);
      return player.velocity;
    });
    expect(unscaled).toEqual(stock);
  });

  it('leaves walking and jumping away from ladders alone', () => {
    const stock = nearLadder(FLOOR_Y);
    const unscaled = nearLadder(FLOOR_Y, withScale(UNSCALED));
    for (let i = 0; i < 128; i++) {
      for (const player of [stock, unscaled]) {
        player.input.back = true;
        player.input.jump = i > 32;
        player.tick(DT);
      }
      expect(unscaled.velocity).toEqual(stock.velocity);
      expect(unscaled.origin).toEqual(stock.origin);
    }
  });
});

describe('jumping off', () => {
  it('pushes away from the face at 270', () => {
    const player = climber(100);
    for (let i = 0; i < 64; i++) player.tick(DT);
    player.input.forward = false;
    player.input.jump = true;
    player.tick(DT);
    expect(player.onLadder).toBe(false);
    // The walk move of the same tick takes it from there: half a tick of gravity twice.
    expect(player.velocity.x).toBeCloseTo(-LADDER_JUMP_OFF_SPEED, 9);
    expect(player.velocity.y).toBeCloseTo(-GRAVITY * DT, 9);
  });

  it('ignores a held jump for the first 0.2s after grabbing, then lets go', () => {
    const player = climber(100);
    player.input.jump = true;
    player.input.forward = false;
    let ticks = 1;
    while (player.onLadder && ticks++ < 64) player.tick(DT);
    expect(player.onLadder).toBe(false);
    expect(ticks * DT).toBeGreaterThan(LADDER_IGNORE_JUMP_TIME);
    expect(ticks * DT).toBeLessThan(LADDER_IGNORE_JUMP_TIME + 2 * DT);
  });
});

describe('topping out onto a ledge level with the ladder top', () => {
  /** A wall whose roof (y 128) is level with the top of the ladder on its west face. */
  function ledgeWorld(): World {
    const world = new World();
    world.solids.push(brushFromAABB(vec3(-512, -64, -512), vec3(512, 0, 512))); // floor
    world.solids.push(brushFromAABB(vec3(100, 0, -200), vec3(512, 128, 200))); // wall, roof at y 128
    world.ladders.push(brushFromAABB(vec3(FACE_X, 0, -24), vec3(100, 128, 24)));
    return world;
  }

  it('climbs onto the roof and stays off the ladder while forward is still held', () => {
    const player = nearLadder(1, makeSettings(), ledgeWorld());
    player.pitch = 30;
    player.input.forward = true;
    let grabs = 0;
    let wasOn = false;
    for (let i = 0; i < 2 * 128; i++) {
      player.tick(DT);
      if (player.onLadder && !wasOn) grabs++;
      wasOn = player.onLadder;
    }
    expect(grabs).toBe(1);
    expect(player.onLadder).toBe(false);
    expect(player.onGround).toBe(true);
    expect(player.origin.y).toBeCloseTo(128 + DIST_EPSILON, 9);
    expect(player.origin.x).toBeGreaterThan(100);
  });
});

// FullLadderMove runs CheckJumpButton whenever jump is held. Inside the grab
// grace period the ladder itself ignores jump, but under water CheckJumpButton
// still sets the swim push.
describe('ladder under water', () => {
  function grabWithJumpHeld(flooded: boolean): PlayerController {
    const world = ladderWorld();
    if (flooded) world.water.push(brushFromAABB(vec3(-512, 0, -512), vec3(512, 600, 512)));
    const player = nearLadder(100, makeSettings(), world);
    player.input.forward = true;
    player.input.jump = true;
    player.tick(DT);
    return player;
  }

  it('held jump during the grace period pushes a submerged climber up at 100', () => {
    const player = grabWithJumpHeld(true);
    expect(player.onLadder).toBe(true);
    expect(player.velocity.y).toBe(100);
    expect(player.origin.y).toBeCloseTo(100 + 100 * DT, 10);
  });

  it('out of the water the velocity is left as it was', () => {
    const player = grabWithJumpHeld(false);
    expect(player.onLadder).toBe(true);
    expect(player.velocity.y).toBe(0);
  });
});

// A climber is MOVETYPE_LADDER, so PlayerMove runs CategorizePosition at the
// start of every command: the floor under a ladder's foot is ground, and it
// stops being ground as soon as the climber moves up. FullLadderMove has no
// gravity and no CheckFalling.
describe('ladder and the ground', () => {
  /** Grabs at floor height, lets go of the keys, and finds the floor a tick later. */
  function atLadderFoot(settings = makeSettings()): PlayerController {
    const player = climber(FLOOR_Y, settings);
    player.origin.y = FLOOR_Y;
    player.input.forward = false;
    player.tick(DT);
    player.tick(DT);
    return player;
  }

  it('a climber resting at the foot is on the ground and still on the ladder', () => {
    const player = atLadderFoot();
    expect(player.onLadder).toBe(true);
    expect(player.onGround).toBe(true);
    expect(player.fallVelocity).toBe(0);
  });

  it('climbing up clears the ground on the next tick and samples a negative fall velocity', () => {
    const player = atLadderFoot();
    player.input.forward = true;
    player.tick(DT);
    expect(player.velocity.y).toBeCloseTo(CLIMB, 9);
    expect(player.onGround).toBe(true); // nothing recategorized yet
    player.tick(DT);
    expect(player.onGround).toBe(false);
    expect(player.fallVelocity).toBeCloseTo(-CLIMB, 9);
  });

  it('moving away from the face at the foot shoves the player off it', () => {
    const player = atLadderFoot();
    player.input.back = true;
    player.tick(DT);
    // Down the ladder at the climb speed, plus 200 along the face normal.
    expect(player.velocity.x).toBeCloseTo(-LADDER_SPEED, 9);
    expect(player.origin.x).toBeCloseTo(xAtGap(1) - LADDER_SPEED * DT, 9);
  });

  it('settings.ladderScaleSpeed scales the climb down in that tick, not the shove', () => {
    const player = atLadderFoot({ ...makeSettings(), ladderScaleSpeed: 0.5 });
    player.input.back = true;
    ladderMove(player); // only the ladder step: the floor would stop the climb down
    expect(player.velocity.x).toBeCloseTo(-LADDER_SPEED, 9);
    expect(player.velocity.y).toBeCloseTo(-LADDER_SPEED * 0.5, 9);
  });

  it('solid a unit under the feet is floor enough for that shove, with no ground', () => {
    const player = atLadderFoot();
    player.input.walk = true; // slow climb: less than a unit in two ticks
    player.input.forward = true;
    player.tick(DT);
    player.tick(DT); // moving up on a ladder: no ground any more
    expect(player.onGround).toBe(false);
    expect(player.origin.y - FLOOR_Y).toBeGreaterThan(0.5);
    expect(player.origin.y - FLOOR_Y).toBeLessThan(1);
    player.input.forward = false;
    player.input.back = true;
    player.tick(DT);
    expect(player.velocity.x).toBeCloseTo(-LADDER_SPEED, 9);
  });

  it('a ladder brush under the feet is not that floor: its contents are not plain solid', () => {
    const world = ladderWorld();
    const SLAB_TOP = 8;
    world.ladders.push(brushFromAABB(vec3(0, 0, -100), vec3(FACE_X, SLAB_TOP, 100))); // lying at the foot
    const player = nearLadder(SLAB_TOP + DIST_EPSILON, makeSettings(), world);
    player.input.walk = true;
    player.input.forward = true;
    player.tick(DT);
    player.tick(DT);
    expect(player.onLadder).toBe(true);
    expect(player.onGround).toBe(false);
    expect(player.origin.y - SLAB_TOP).toBeLessThan(1);
    player.input.forward = false;
    player.input.back = true;
    player.tick(DT);
    // No shove: only down the ladder, at the slow climb speed.
    expect(player.velocity.x).toBeCloseTo(0, 9);
    expect(player.velocity.y).toBeCloseTo(-CLIMB * LADDER_SLOW_CLIMB_MODIFIER, 9);
  });

  it('the same keys higher up only climb down', () => {
    const player = climber(100);
    player.input.forward = false;
    player.input.back = true;
    player.tick(DT);
    expect(player.velocity.x).toBeCloseTo(0, 9);
    expect(player.velocity.y).toBeCloseTo(-CLIMB, 9);
  });

  it('climbing down onto the floor lands without a fall check', () => {
    const settings = makeSettings();
    settings.stamina.enabled = true;
    const player = climber(40, settings);
    player.pitch = 60; // looking up: back goes straight down the ladder
    player.input.forward = false;
    player.input.back = true;
    let ticks = 0;
    while (!player.onGround && ticks++ < 128) player.tick(DT);
    expect(player.onGround).toBe(true);
    expect(player.onLadder).toBe(true);
    expect(player.origin.y).toBeLessThan(2);
    expect(player.stamina).toBe(0);
    expect(player.fallVelocity).toBe(0);
  });

  it('a push-off from the foot keeps its 270 with the perfect-bhop carry on', () => {
    const settings = makeSettings();
    settings.autobhop = false;
    settings.perf.enabled = true;
    const player = atLadderFoot(settings);
    player.hasJumpedBefore = true;
    for (let t = 0; t < LADDER_IGNORE_JUMP_TIME; t += DT) player.tick(DT);
    expect(player.onGround).toBe(true);
    player.input.jump = true;
    player.tick(DT);
    expect(player.onLadder).toBe(false);
    expect(player.velocity.x).toBeCloseTo(-LADDER_JUMP_OFF_SPEED, 9);
    expect(player.velocity.y).toBeGreaterThan(250); // ground under the feet: a real jump on top
    expect(player.lastHopQuality).toBe('normal');
  });

  it('a push-off on the tick the feet find the floor is no perfect bhop either', () => {
    const settings = makeSettings();
    settings.autobhop = false;
    settings.perf.enabled = true;
    const player = climber(FLOOR_Y, settings);
    player.origin.y = FLOOR_Y;
    player.velocity.y = 0; // not climbing: this tick's categorize finds the floor
    player.ladderJumpAllowedAt = 0; // grace period over
    player.hasJumpedBefore = true;
    player.input.forward = false;
    player.input.jump = true;
    player.tick(DT);
    expect(player.onLadder).toBe(false);
    expect(player.velocity.x).toBeCloseTo(-LADDER_JUMP_OFF_SPEED, 9);
    expect(player.velocity.y).toBeGreaterThan(250);
    expect(player.lastHopQuality).toBe('normal');
  });

  it('held jump while grabbing from the ground is a real jump, carried up with no gravity', () => {
    const player = nearLadder(FLOOR_Y);
    player.onGround = true;
    player.input.forward = true;
    player.input.jump = true;
    player.tick(DT);
    // CheckJumpButton adds the impulse, then FinishGravity takes half a tick off.
    const launch = JUMP_VELOCITY - GRAVITY * DT * 0.5;
    expect(player.onLadder).toBe(true);
    expect(player.onGround).toBe(false);
    expect(player.velocity.y).toBeCloseTo(launch, 9);

    for (let i = 0; i < 10; i++) player.tick(DT);
    expect(player.onLadder).toBe(true);
    expect(player.velocity.y).toBeCloseTo(launch, 9);
    expect(player.origin.y).toBeCloseTo(FLOOR_Y + launch * DT * 11, 6);

    // Past the grace period the held jump pushes off the face as usual.
    player.input.forward = false;
    let ticks = 11;
    while (player.onLadder && ticks++ < 64) player.tick(DT);
    expect(player.onLadder).toBe(false);
    expect(ticks * DT).toBeGreaterThan(LADDER_IGNORE_JUMP_TIME);
    expect(ticks * DT).toBeLessThan(LADDER_IGNORE_JUMP_TIME + 3 * DT);
    expect(player.velocity.x).toBeCloseTo(-LADDER_JUMP_OFF_SPEED, 9);
  });
});

// "We may have walked off the edge of a cliff, check backward to see if we
// can grab a ladder once over the edge." (CGameMovement::LadderMove)
describe('catching a ladder after walking off the ledge above it', () => {
  const ROOF_Y = 128;

  /** A roof with a ladder down its west face, flush with the roof edge. */
  function cliffWorld(): World {
    const world = new World();
    world.solids.push(brushFromAABB(vec3(-512, -64, -512), vec3(512, 0, 512))); // floor
    world.solids.push(brushFromAABB(vec3(100, 0, -200), vec3(512, ROOF_Y, 200))); // roof at y 128
    world.ladders.push(brushFromAABB(vec3(FACE_X, 0, -24), vec3(100, ROOF_Y, 24)));
    return world;
  }

  /** Just past the edge, still walking away from it, as on the tick after walking off. */
  function pastTheEdge(): PlayerController {
    const player = new PlayerController(cliffWorld(), makeSettings(), vec3(xAtGap(3), ROOF_Y + DIST_EPSILON, 0));
    player.hasWalkMovedSinceLastJump = true;
    player.yaw = YAW_INTO_LADDER + 180;
    player.input.forward = true;
    player.velocity.x = -100;
    player.velocity.z = 1;
    return player;
  }

  it('snaps the player back against the ladder, below the edge, and replaces the velocity', () => {
    const player = pastTheEdge();
    player.tick(DT);
    expect(player.onLadder).toBe(true);
    expect(player.ladderNormal).toEqual(vec3(-1, 0, 0));
    // The walk-off velocity is gone. What is left is this tick's climb: forward
    // points away from the face, which goes down the ladder.
    expect(player.velocity.x).toBeCloseTo(0, 9);
    expect(player.velocity.z).toBeCloseTo(0, 9);
    expect(player.velocity.y).toBeCloseTo(-CLIMB, 9);
    expect(player.origin.x).toBeCloseTo(xAtGap(DIST_EPSILON), 9);
    // The catch trace starts 6 units down and rises toward the old height as it goes back.
    expect(player.origin.y).toBeLessThan(ROOF_Y - LADDER_EDGE_GRAB_HEIGHT_DELTA);
    expect(player.origin.y).toBeGreaterThan(ROOF_Y - LADDER_EDGE_GRAB_HEIGHT_DELTA - 2);
  });

  it('only while a movement key is held', () => {
    const player = pastTheEdge();
    player.input.forward = false;
    const startX = player.origin.x;
    player.tick(DT);
    expect(player.onLadder).toBe(false);
    // Not snapped back and not stopped either: the fall carries on.
    expect(player.velocity.x).toBeCloseTo(-100, 9);
    expect(player.origin.x).toBeCloseTo(startX - 100 * DT, 9);
  });

  it('inside the grace period of an earlier grab, a held jump leaves the caught player still', () => {
    const player = pastTheEdge();
    player.ladderJumpAllowedAt = player.time + LADDER_IGNORE_JUMP_TIME; // let go of a ladder a moment ago
    player.input.jump = true;
    const startY = player.origin.y;
    player.tick(DT);
    expect(player.onLadder).toBe(true);
    // The catch zeroes the velocity and the ignored jump does not replace it.
    expect(player.velocity).toEqual(vec3(0, 0, 0));
    expect(player.origin.x).toBeCloseTo(xAtGap(DIST_EPSILON), 9);
    expect(player.origin.y).toBeLessThan(startY - LADDER_EDGE_GRAB_HEIGHT_DELTA + 2);
  });

  it('starts no jump grace period: a held jump pushes off on the next tick', () => {
    const player = pastTheEdge();
    player.tick(DT);
    player.input.jump = true;
    player.tick(DT);
    expect(player.onLadder).toBe(false);
    expect(player.velocity.x).toBeCloseTo(-LADDER_JUMP_OFF_SPEED, 9);
  });

  it('happens for real when a player walks off the roof at an angle', () => {
    const player = new PlayerController(cliffWorld(), makeSettings(), vec3(160, ROOF_Y + DIST_EPSILON, 0));
    player.yaw = 100; // toward -x, a little off axis
    player.input.forward = true;
    let ticks = 0;
    while (!player.onLadder && ticks++ < 256) player.tick(DT);
    expect(player.onLadder).toBe(true);
    expect(player.origin.y).toBeGreaterThan(ROOF_Y - LADDER_EDGE_GRAB_HEIGHT_DELTA - 2);
    expect(player.origin.x).toBeLessThan(xAtGap(0));
  });

  it('not after a jump', () => {
    const player = pastTheEdge();
    player.hasWalkMovedSinceLastJump = false;
    player.tick(DT);
    expect(player.onLadder).toBe(false);
  });

  it('a held jump in the air clears the walked-off state', () => {
    const player = pastTheEdge();
    player.origin.x = xAtGap(60); // out of reach for now
    player.input.jump = true;
    player.tick(DT);
    expect(player.hasWalkMovedSinceLastJump).toBe(false);
  });

  it('not while moving up, and not when falling at 50 or more', () => {
    for (const vy of [1, -LADDER_EDGE_MAX_FALL_SPEED]) {
      const player = pastTheEdge();
      player.velocity.y = vy;
      player.tick(DT);
      expect(player.onLadder).toBe(false);
    }
    const slow = pastTheEdge();
    slow.velocity.y = -LADDER_EDGE_MAX_FALL_SPEED + 1;
    slow.tick(DT);
    expect(slow.onLadder).toBe(true);
  });

  it('needs both horizontal velocity components to be non-zero, as the C++ tests them', () => {
    const player = pastTheEdge();
    player.velocity.z = 0;
    player.tick(DT);
    expect(player.onLadder).toBe(false);
  });

  it('not from the ground', () => {
    const player = pastTheEdge();
    player.origin.x = xAtGap(-1); // still over the top of the ladder
    player.onGround = true;
    player.tick(DT);
    expect(player.onLadder).toBe(false);
    expect(player.onGround).toBe(true);
  });
});
