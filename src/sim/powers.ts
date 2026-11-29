import type { Walker } from './walker';
import type { TribeState } from './tribe';

/**
 * Divine powers a tribe's god can cast at a map tile for a fixed mana cost.
 * More are added in later stages; each is one entry here plus its effect in
 * World.castPower.
 */
export type PowerKind = 'beacon';

export const POWER_COSTS: Record<PowerKind, number> = {
    beacon: 20,
};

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
 * other tile). Close to the beacon, walkers settle, wander and raid as usual.
 */
export function pullToBeacons(walkers: Walker[], tribes: TribeState[]): void {
    for (const w of walkers) {
        const beacon = tribes[w.tribe]?.beacon;
        if (!beacon) continue;
        const goal = w.seeking;
        const raiding = goal !== null && (goal.tx !== beacon.tx || goal.ty !== beacon.ty);
        if (raiding) continue;
        const distance = Math.max(Math.abs(w.tileX - beacon.tx), Math.abs(w.tileY - beacon.ty));
        if (distance > BEACON_RADIUS) w.seek(beacon.tx, beacon.ty);
    }
}
