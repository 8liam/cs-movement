/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
// Per-tick player simulation following Source's CGameMovement pipeline
// (see NOTICE): duck -> ladder -> CheckWater -> StartGravity ->
// CheckJumpButton -> Friction/Accelerate (ground) or AirAccelerate (air/surf)
// + TryPlayerMove -> CategorizePosition -> FinishGravity. At least waist-deep
// in water the middle is CheckWaterJump -> CheckJumpButton -> WaterMove with
// no gravity at all. All state is in Source units, Y-up.
//
// This class IS a MovementContext (see MovementContext.ts) — its fields are
// passed by reference to each extracted behavior (Jump, WalkMove, ...), so
// tick() is a thin, ordered sequence of calls with no extra allocation.

import { simpleSpline } from '../math/spline.js';
import { type Vec3, clone, copy, length2D, set, vec3 } from '../math/vec3.js';
import { recoverStamina } from '../physics/Stamina/Stamina.js';
import { createTraceResult } from '../physics/Collision/Collision.js';
import type { TraceResult } from '../physics/Collision/Collision.types.js';
import type { World } from '../physics/World/World.js';
import type { Settings } from '../settings/Settings.js';

import { type InputState, type MovementContext } from './MovementContext.js';
import { bodyOf } from './Body/Body.js';
import { filterDuckKey, updateDuck } from './Duck/Duck.js';
import { DUCK_SPEED_IDEAL } from './Duck/Duck.config.js';
import { readDuckKey, updateSourceDuck } from './SourceDuck/SourceDuck.js';
import { fullLadderMove, ladderMove } from './Ladder/Ladder.js';
import { checkJump } from './Jump/Jump.js';
import { checkVelocity } from './CheckVelocity/CheckVelocity.js';
import { finishGravity, startGravity } from './Gravity/Gravity.js';
import { walkMove } from './WalkMove/WalkMove.js';
import { airMove } from './AirMove/AirMove.js';
import { categorizePosition } from './CategorizePosition/CategorizePosition.js';
import { checkFalling } from './CheckFalling/CheckFalling.js';
import { commandMaxSpeed } from './CurrentMaxSpeed/CurrentMaxSpeed.js';
import { checkWater, createWaterProbes, resetWaterProbes } from './CheckWater/CheckWater.js';
import { WATER_LEVEL } from './CheckWater/CheckWater.config.js';
import type { WaterLevel, WaterProbes } from './CheckWater/CheckWater.types.js';
import { forgetRamp, tryPlayerMove } from './TryPlayerMove/TryPlayerMove.js';
import { checkWaterJump, waterJump } from './WaterJump/WaterJump.js';
import { waterMove } from './WaterMove/WaterMove.js';
import { START_OF_TICK_LIFTOFF_VELOCITY } from './CategorizePosition/CategorizePosition.config.js';
import { createKztPrestrafe, dropKztBoost, resetKztPrestrafe, updateKztPrestrafe } from './KztPrestrafe/KztPrestrafe.js';
import { createSimpleKz, dropSimpleKzBoost, noteJumpKey, resetSimpleKz, updateSimpleKz } from './SimpleKz/SimpleKz.js';
import { checkStuck } from './StuckCheck/StuckCheck.js';
import { detectBlockedMove } from './BlockedMove/BlockedMove.js';
import { createMouseInputHandlers } from './MouseInput/MouseInput.js';
import { ContactLog } from './ContactLog/ContactLog.js';
import { TickHistory } from './TickHistory/TickHistory.js';

/** Optional host hooks. Movement never logs or touches globals on its own. */
export interface PlayerOptions {
  /** Called on anomalies (unstuck pops, velocity kills). Default: no-op. */
  log?: (msg: string) => void;
}

export class PlayerController implements MovementContext {
  readonly world: World;
  readonly settings: Settings;
  readonly log: (msg: string) => void;

  origin: Vec3;
  velocity = vec3();
  yaw = 0; // degrees; 0 looks down -Z
  pitch = 0;

  onGround = false;
  surfaceFriction = 1;
  groundNormal = vec3(0, 1, 0);
  ducked = false;
  ducking = false;
  duckFlag = false;
  duckHeld = false;
  duckFrac = 0; // m_flDuckAmount: 0 standing, 1 ducked (drives eye height)
  duckSpeed = DUCK_SPEED_IDEAL;
  rawDuckPrev = false;
  lastDuckTime = Number.NEGATIVE_INFINITY;
  fullDuckX = 0;
  fullDuckZ = 0;
  duckTimer = 0;
  /** Max speed for the current tick (walk key, stamina and duck applied). */
  maxSpeed: number;
  /** Only does something while settings.kztPrestrafe is on. */
  readonly kztPrestrafe = createKztPrestrafe();
  /** Only does something while settings.simpleKz is on. */
  readonly simpleKz = createSimpleKz();
  time = 0;
  onLadder = false;
  readonly ladderNormal = vec3();

  /** 0 dry, 1 feet wet, 2 waist-deep (swimming starts here), 3 eyes under. Compare with WATER_LEVEL. */
  waterLevel: WaterLevel = WATER_LEVEL.NotInWater;
  /** Milliseconds left of a hop out of the water onto a ledge; 0 when not water jumping. */
  waterJumpTime = 0;
  readonly waterJumpVel = vec3();
  readonly waterProbes: WaterProbes = createWaterProbes();

  /** True while standing on a surf-steep slope (airborne rules, no friction). */
  surfing = false;
  /** True from the moment surfing starts until the next real ground landing. */
  surfedSinceGrounded = false;

  // Interpolation snapshots (position + eye height per tick).
  prevPos: Vec3;
  currPos: Vec3;
  prevEye: number;
  currEye: number;

  landPunch = 0; // downward view offset from landing, decays each tick

  /** 0..settings.stamina.max; only meaningful while settings.stamina.enabled. */
  stamina = 0;
  /** Quality of the most recent takeoff; only set while settings.perf.enabled. */
  lastHopQuality: 'perfect' | 'normal' | null = null;

  readonly input: InputState = {
    forward: false,
    back: false,
    left: false,
    right: false,
    jump: false,
    duck: false,
    walk: false,
    reset: false,
  };

  oldJump = false; // was +jump held last tick (Source's pogo-stick check)
  // Space is a real held key — input.jump should track it continuously.
  // mwheelup/mwheeldown has no keyup of its own and, per Source's own
  // command-frame batching, each notch is meant to register as exactly one
  // tick's worth of "+jump" rather than a timed hold — see bindInput()'s
  // wheel handler and tick()'s consumption of wheelJumpQueued below.
  private keyJumpHeld = false;
  private wheelJumpQueued = false;
  // Only true once bindInput() has wired up real listeners — tick() must
  // never touch input.jump on its own otherwise, since tests throughout this
  // codebase drive it directly (player.input.jump = true) without binding.
  private inputBound = false;
  ladderJumpAllowedAt = 0;
  hasWalkMovedSinceLastJump = false;
  fallVelocity = 0;
  groundTicksSinceLanding = 0; // ground-friction ticks elapsed since landing
  // Gravity settling you onto the ground you spawned on isn't a jump landing
  // — this only flips true the moment checkJump actually launches a real
  // jump, so the perfect-bhop carry can never fire on a jump with no
  // previous jump to chain from (see Jump.ts).
  hasJumpedBefore = false;
  /** Horizontal velocity snapshotted the instant of the last landing; see PerfBonus. */
  landingVelocity = vec3();
  stuckTicks = 0;
  blockedTicks = 0;
  contactsThisTick = new ContactLog();

  // Scratch vectors — reused across ticks to avoid allocation.
  readonly wishDir = vec3();
  readonly moveEnd = vec3();
  readonly tmpA = vec3();
  readonly tmpB = vec3();
  readonly traceResult: TraceResult = createTraceResult();

  // Rolling per-tick history for dumpMovementLog(). Not part of
  // MovementContext — this is PlayerController's own diagnostic API.
  private readonly tickHistory = new TickHistory();
  private readonly spawn: Vec3;

  constructor(world: World, settings: Settings, spawn: Vec3, opts: PlayerOptions = {}) {
    this.world = world;
    this.settings = settings;
    this.log = opts.log ?? (() => {});
    this.spawn = clone(spawn);
    this.origin = clone(spawn);
    this.prevPos = clone(spawn);
    this.currPos = clone(spawn);
    this.maxSpeed = settings.runSpeed;
    this.prevEye = bodyOf(settings).eyeStand;
    this.currEye = this.prevEye;
  }

  /**
   * Rolling record of every simulated tick (position, velocity, inputs,
   * contact planes), oldest first. Pull it when you want a movement dump —
   * the library never registers globals to push it anywhere.
   */
  tickHistoryText(): string {
    return this.tickHistory.toString();
  }

  get mins(): Vec3 {
    return bodyOf(this.settings).mins;
  }

  get maxs(): Vec3 {
    const { duckMaxs, standMaxs } = bodyOf(this.settings);
    return this.ducked ? duckMaxs : standMaxs;
  }

  get eyeHeight(): number {
    // SetDuckedEyeOffset eases the view height with SimpleSpline.
    const { eyeStand, eyeDuck } = bodyOf(this.settings);
    return eyeStand + (eyeDuck - eyeStand) * simpleSpline(this.duckFrac);
  }

  get horizontalSpeed(): number {
    return length2D(this.velocity);
  }

  // -- Input ----------------------------------------------------------------

  bindInput(target: HTMLElement): void {
    this.inputBound = true;
    const keyMap: Record<string, keyof InputState | undefined> = {
      KeyW: 'forward',
      KeyS: 'back',
      KeyA: 'left',
      KeyD: 'right',
      ShiftLeft: 'walk',
      ControlLeft: 'duck',
      KeyC: 'duck',
      KeyR: 'reset',
    };
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        this.keyJumpHeld = true;
        e.preventDefault();
        return;
      }
      const action = keyMap[e.code];
      if (action) {
        this.input[action] = true;
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.keyJumpHeld = false;
        return;
      }
      const action = keyMap[e.code];
      if (action) this.input[action] = false;
    });

    // bind "mwheelup" "+jump" / "mwheeldown" "+jump": the standard chasemod
    // bind, alongside space rather than instead of it. Scrolling the wheel
    // through one physical motion (bottom notch to top notch) doesn't fire
    // one 'wheel' event — it fires a rapid burst of a dozen-plus, each one a
    // genuine, independent +jump/-jump pair. That's the whole mechanism
    // behind chasemod wheel-bhop: spamming +jump repeatedly gives many
    // independent chances for one press to land on the exact tick after a
    // landing and catch a perfect rejump.
    //
    // A wall-clock timed pulse (tried here previously, twice) can't get this
    // right: too long a pulse and consecutive notches merge into one
    // continuous "held" state — which, exactly like holding spacebar down
    // through a landing, fails the pogo-stick re-press check for real, not
    // just in this sim; too short and a pulse can lapse between physics
    // ticks depending on frame timing, silently eating the notch. Neither
    // duration is really "correct" because milliseconds are the wrong unit
    // — what actually matters is *ticks*, since that's what checkJump reads.
    // So: a wheel event just queues a request; tick() consumes it as
    // exactly one tick's worth of "+jump" and clears it immediately after,
    // regardless of how much wall-clock time that request sat queued.
    // Multiple events queued between two ticks (a whole burst arriving
    // within one rendered frame) collapse into that same single tick's
    // press — which matches Source's own per-command-frame batching, not a
    // bug — while a fresh event arriving after the previous one was
    // consumed re-arms a genuinely new press, so a spam spread across many
    // ticks gets many independent chances, never one merged hold.
    window.addEventListener(
      'wheel',
      (e) => {
        if (document.pointerLockElement !== target || e.deltaY === 0) return;
        e.preventDefault();
        this.wheelJumpQueued = true;
      },
      { passive: false },
    );

    const { onPointerLockChange, onMouseMove } = createMouseInputHandlers(this);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== target) return;
      onMouseMove(e.movementX, e.movementY);
    });
  }

  respawn(): void {
    copy(this.origin, this.spawn);
    set(this.velocity, 0, 0, 0);
    copy(this.prevPos, this.spawn);
    copy(this.currPos, this.spawn);
    this.onGround = false;
    this.surfaceFriction = 1;
    set(this.groundNormal, 0, 1, 0);
    this.onLadder = false;
    set(this.ladderNormal, 0, 0, 0);
    this.ladderJumpAllowedAt = 0;
    this.hasWalkMovedSinceLastJump = false;
    this.waterLevel = WATER_LEVEL.NotInWater;
    this.waterJumpTime = 0;
    set(this.waterJumpVel, 0, 0, 0);
    this.ducked = false;
    this.ducking = false;
    this.duckFlag = false;
    this.duckHeld = false;
    this.duckFrac = 0;
    this.duckSpeed = DUCK_SPEED_IDEAL;
    this.maxSpeed = this.settings.runSpeed;
    resetKztPrestrafe(this.kztPrestrafe, this.yaw);
    resetSimpleKz(this.simpleKz, this.yaw);
    this.rawDuckPrev = false;
    this.lastDuckTime = Number.NEGATIVE_INFINITY;
    this.fullDuckX = 0;
    this.fullDuckZ = 0;
    this.duckTimer = 0;
    this.prevEye = bodyOf(this.settings).eyeStand;
    this.currEye = this.prevEye;
    this.landPunch = 0;
    this.fallVelocity = 0;
    this.stuckTicks = 0;
    this.blockedTicks = 0;
    this.stamina = 0;
    this.groundTicksSinceLanding = 0;
    this.hasJumpedBefore = false;
    this.surfing = false;
    this.surfedSinceGrounded = false;
    forgetRamp(this);
    set(this.landingVelocity, 0, 0, 0);
    this.lastHopQuality = null;
  }

  // -- Simulation -----------------------------------------------------------

  tick(dt: number): void {
    copy(this.prevPos, this.currPos);
    this.prevEye = this.currEye;
    resetWaterProbes(this);

    // Space stays pressed for as long as it's physically held; a queued
    // wheel notch is consumed for exactly this one tick and then gone,
    // whether or not Space is also down — see bindInput()'s wheel handler.
    if (this.inputBound) {
      this.input.jump = this.keyJumpHeld || this.wheelJumpQueued;
      this.wheelJumpQueued = false;
    }

    if (this.input.reset) {
      this.input.reset = false;
      this.respawn();
    }

    this.time += dt;
    // PlayerMove opens with CheckParameters: the duck key filter, then the
    // max speed for the whole tick, from the velocity and the stamina the
    // tick starts with. ReduceTimers (stamina recovery) comes after it.
    const isSourceDuck = this.settings.game === 'css';
    if (isSourceDuck) readDuckKey(this);
    else filterDuckKey(this);
    updateKztPrestrafe(this, dt);
    updateSimpleKz(this, dt);
    this.maxSpeed = commandMaxSpeed(this);
    if (this.settings.stamina.enabled) {
      this.stamina = recoverStamina(this.stamina, this.settings.stamina.recoveryRate, dt);
    }

    if (!checkStuck(this)) {
      // A climber is recategorized here (that is what puts the ground under
      // a player at a ladder's foot). Anyone else keeps last tick's answer,
      // unless shot upward fast enough (jump pad, boost) to leave the ground.
      if (this.onLadder) categorizePosition(this);
      else if (this.onGround && this.velocity.y > START_OF_TICK_LIFTOFF_VELOCITY) this.onGround = false;
      // "If we are not on ground, store off how fast we are moving down."
      // Before the duck, which can land the player by recategorizing.
      if (!this.onGround) this.fallVelocity = -this.velocity.y;
      if (isSourceDuck) updateSourceDuck(this, dt);
      else updateDuck(this, dt);
      // A push-off inside ladderMove clears onLadder and leaves the rest of
      // the tick to the walk move below, like Source switching the movetype
      // to WALK inside LadderMove. Time at a ladder's foot is ground time,
      // so a push-off from there never counts as a perfect bhop (PerfBonus).
      if (!ladderMove(this)) this.onLadder = false;
      else if (this.onGround) this.groundTicksSinceLanding++;
      if (this.onLadder) {
        fullLadderMove(this, dt);
      } else {
        // FullWalkMove opens with CheckWater. The duck above saw last tick's
        // waterLevel unless it recategorized.
        const swimming = checkWater(this);
        // FullWalkMove order: half gravity, jump, ground friction/walk or
        // air move, categorize, the other half gravity, and finally ground
        // zeroes vertical speed. Gravity is skipped, both halves, while at
        // least waist-deep in water.
        if (!swimming) startGravity(this, dt);
        if (this.waterJumpTime !== 0) {
          // Hopping out of the water onto a ledge: the stored push and
          // nothing else until the timer runs out or the feet are dry.
          waterJump(this, dt);
          tryPlayerMove(this, dt);
          checkWater(this);
        } else if (swimming) {
          if (this.waterLevel === WATER_LEVEL.Waist) checkWaterJump(this);
          checkJump(this, dt);
          waterMove(this, dt);
          categorizePosition(this);
          if (this.onGround) this.velocity.y = 0;
        } else {
          checkJump(this, dt);
          if (this.onGround) {
            this.velocity.y = 0;
            this.fallVelocity = 0;
          }
          checkVelocity(this.velocity);
          if (this.onGround) {
            walkMove(this, dt);
            this.hasWalkMovedSinceLastJump = true;
            this.groundTicksSinceLanding++;
          } else {
            dropKztBoost(this);
            dropSimpleKzBoost(this);
            airMove(this, dt);
          }
          categorizePosition(this);
          checkVelocity(this.velocity);
          if (!checkWater(this)) finishGravity(this, dt);
          if (this.onGround) this.velocity.y = 0;
          checkFalling(this);
        }
      }
    }

    // CBasePlayer::PostThink, after every command: "if ( GetFlags() &
    // FL_ONGROUND ) m_Local.m_flFallVelocity = 0". A fall speed that no
    // landing check consumed (a swimmer touching the bottom) ends here.
    if (this.onGround) this.fallVelocity = 0;

    detectBlockedMove(this);

    // Landing view punch (render-only, optional).
    this.landPunch *= Math.max(0, 1 - 10 * dt);
    this.oldJump = this.input.jump;
    noteJumpKey(this, dt);
    this.recordTick();

    copy(this.currPos, this.origin);
    this.currEye = this.eyeHeight;
  }

  private recordTick(): void {
    this.tickHistory.record(this);
    this.contactsThisTick.clear();
  }
}
