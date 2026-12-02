import type { BuildingLevel } from './flatness';
import type { Controller, TribeId, TribePolicy } from './tribe';
import type { GameEvent } from './world';

/**
 * Plain-data copies of the simulation, safe to turn into JSON and back. A
 * world restored from a snapshot continues exactly as the original would
 * have: same random numbers, same walker plans, same growth timers.
 * (Running god scripts are not part of it; they restart when a game is loaded.)
 */

export interface WalkerSnapshot {
    id: number;
    tribe: TribeId;
    strength: number;
    x: number;
    y: number;
    prevX: number;
    prevY: number;
    targetTx: number;
    targetTy: number;
    headingX: number;
    headingY: number;
    waitTicks: number;
    settleDelay: number;
    homelessTicks: number;
    /** Ticks spent in the sea. Missing in older saves (0). */
    drowningTicks?: number;
    goal: { tx: number; ty: number } | null;
    /** Whether `goal` is its god's order. Missing in older saves (not ordered). */
    ordered?: boolean;
}

export interface BuildingSnapshot {
    id: number;
    tribe: TribeId;
    tx: number;
    ty: number;
    level: BuildingLevel;
    population: number;
    growthTimer: number;
}

export interface TribeSnapshot {
    controller: Controller;
    mana: number;
    beacon: { tx: number; ty: number } | null;
    /** Missing in older saves (the default policy). */
    policy?: TribePolicy;
}

export interface WorldSnapshot {
    size: number;
    maxHeight: number;
    /** Corner heights, row by row. */
    heights: number[];
    tick: number;
    /** State of the seeded random generator. */
    random: number;
    nextWalkerId: number;
    nextBuildingId: number;
    tribes: TribeSnapshot[];
    walkers: WalkerSnapshot[];
    buildings: BuildingSnapshot[];
    /** Swamp tiles: tile index (ty * size + tx) and the corner heights it had when it became swamp. */
    swamps: Array<[number, number[]]>;
    /** Events the scripted gods have not heard yet. */
    pendingGodEvents: GameEvent[];
}
