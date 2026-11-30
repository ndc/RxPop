import type { Walker } from './walker';
import type { TribeState } from './tribe';
import type { Heightmap } from './heightmap';

/**
 * Divine powers a tribe's god can cast at a map tile for a fixed mana cost.
 * More are added in later stages; each is one entry here plus its effect in
 * World.castPower.
 */
export type PowerKind = 'beacon' | 'earthquake' | 'swamp' | 'flood';

export const POWER_COSTS: Record<PowerKind, number> = {
    beacon: 20,
    earthquake: 120,
    swamp: 80,
    flood: 400,
};

/** Swamp covers the land tiles within this many tiles of the target. */
export const SWAMP_RADIUS = 2;

export interface CastResult {
    ok: boolean;
    /** Mana charged (0 when refused). */
    cost: number;
    /** Why a cast was refused. */
    reason?: 'mana' | 'target';
}

/** Walkers further than this (in tiles, diagonals counting as one) from their beacon are pulled back to it. */
export const BEACON_RADIUS = 4;

/**
 * Walkers of a tribe with a beacon are drawn to it: any walker more than
 * BEACON_RADIUS from it heads there, unless it is out raiding (seeking some
 * other tile) or under its god's order. Close to the beacon, walkers settle, wander and raid as usual.
 */
export function pullToBeacons(walkers: Walker[], tribes: TribeState[]): void {
    for (const w of walkers) {
        const beacon = tribes[w.tribe]?.beacon;
        if (!beacon || w.isOrdered) continue;
        const goal = w.seeking;
        const raiding = goal !== null && (goal.tx !== beacon.tx || goal.ty !== beacon.ty);
        if (raiding) continue;
        const distance = Math.max(Math.abs(w.tileX - beacon.tx), Math.abs(w.tileY - beacon.ty));
        if (distance > BEACON_RADIUS) w.seek(beacon.tx, beacon.ty);
    }
}

/** An earthquake shakes corners within this many tiles of the target tile. */
export const EARTHQUAKE_RADIUS = 3;
/** Random one-step jolts an earthquake tries. */
export const EARTHQUAKE_JOLTS = 30;

/**
 * Shake the land around tile (tx, ty): EARTHQUAKE_JOLTS random raises and
 * lowers of corners near it. Flat land breaks up, so buildings there shrink or
 * collapse at the next tick. A jolt whose slope would spread outside the
 * quake's area is skipped, so the damage stays local. Returns corners changed.
 */
export function earthquake(map: Heightmap, tx: number, ty: number, random: () => number): number {
    // The quake's area: corners of the tiles within the radius.
    const x0 = Math.max(0, tx - EARTHQUAKE_RADIUS);
    const y0 = Math.max(0, ty - EARTHQUAKE_RADIUS);
    const x1 = Math.min(map.size, tx + 1 + EARTHQUAKE_RADIUS);
    const y1 = Math.min(map.size, ty + 1 + EARTHQUAKE_RADIUS);
    let changed = 0;

    for (let i = 0; i < EARTHQUAKE_JOLTS; i++) {
        const x = x0 + Math.floor(random() * (x1 - x0 + 1));
        const y = y0 + Math.floor(random() * (y1 - y0 + 1));
        const up = random() < 0.5;
        const trial = map.clone();
        if ((up ? trial.raise(x, y) : trial.lower(x, y)) === 0) continue;
        if (!changesStayInside(map, trial, x0, y0, x1, y1)) continue;
        changed += up ? map.raise(x, y) : map.lower(x, y);
    }
    return changed;
}

/** Whether every corner that differs between `before` and `after` lies in [x0..x1] × [y0..y1]. */
function changesStayInside(before: Heightmap, after: Heightmap, x0: number, y0: number, x1: number, y1: number): boolean {
    // Slopes spread at most one corner per height step, so look a maxHeight margin around the area.
    const m = before.maxHeight;
    for (let y = Math.max(0, y0 - m); y <= Math.min(before.size, y1 + m); y++) {
        for (let x = Math.max(0, x0 - m); x <= Math.min(before.size, x1 + m); x++) {
            const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
            if (!inside && after.get(x, y) !== before.get(x, y)) return false;
        }
    }
    return true;
}
