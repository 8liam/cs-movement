/**
 * @license
 * @unsurf/cs-movement — Counter-Strike style movement physics
 * Copyright 2026 unsurf
 * SPDX-License-Identifier: LicenseRef-See-NOTICE
 */
export const LADDER_SPEED = 200; // MAX_CLIMB_SPEED: base climb speed per input axis
export const LADDER_JUMP_OFF_SPEED = 270; // push away from ladder on jump
/** ClimbSpeed(): holding duck or walk climbs at this fraction (CS_PLAYER_SPEED_CLIMB_MODIFIER). */
export const LADDER_SLOW_CLIMB_MODIFIER = 0.34;
/** sv_ladder_scale_speed: final scale on every climb velocity. Default of settings.ladderScaleSpeed. */
export const LADDER_SCALE_SPEED = 0.78;
/** Upper bound of the sv_ladder_scale_speed cvar: the engine clamps a higher value to this. */
export const LADDER_SCALE_SPEED_MAX = 1;
/** sv_ladder_dampen: lateral drift is cut to this fraction when moving off the ladder face at a steep angle. */
export const LADDER_DAMPEN = 0.2;
/** sv_ladder_angle: cosine of the incidence angle below which LADDER_DAMPEN applies. */
export const LADDER_ANGLE = -0.707;
/** IGNORE_JUMP_TIME: seconds after grabbing a ladder during which jump is ignored. */
export const LADDER_IGNORE_JUMP_TIME = 0.2;
/** LadderDistance(): how far along the wish direction a walker's hull is traced for a ladder. */
export const LADDER_DISTANCE = 2;
/** LadderDistance() for a player already climbing: traced this far into the ladder to stay on it. */
export const LADDER_DISTANCE_ATTACHED = 10;
/** LADDER_EDGE_GRAB_DISTACE: how far back a player who walked off a ledge is traced for a ladder. */
export const LADDER_EDGE_GRAB_DISTANCE = 24;
/** LADDER_EDGE_GRAB_HEIGHT_DELTA: that trace starts this far below the feet. */
export const LADDER_EDGE_GRAB_HEIGHT_DELTA = 6;
/** The ledge catch only applies while falling slower than this (u/s). */
export const LADDER_EDGE_MAX_FALL_SPEED = 50;
/** A climber with solid this far under the feet counts as standing on the floor. */
export const LADDER_FLOOR_PROBE_DEPTH = 1;
