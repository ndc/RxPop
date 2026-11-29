import type { Walker } from './walker';
import type { Building } from './building';

export type RaidResult = 'captured' | 'repelled' | 'razed';

/**
 * A walker attacks an enemy building. The walker is always used up.
 * - stronger than the people inside: the building is captured; it changes
 *   tribe and the surviving attackers move in
 * - weaker: the building loses as many people as the walker had
 * - equal: everyone dies and the building is left empty (razed)
 */
export function raid(walker: Walker, building: Building): RaidResult {
    const attackers = walker.strength;
    walker.strength = 0;
    if (attackers > building.population) {
        building.population = attackers - building.population;
        building.tribe = walker.tribe;
        return 'captured';
    }
    building.population -= attackers;
    return building.population > 0 ? 'repelled' : 'razed';
}

/** Enemy walkers closer than this (in tiles) fight. */
export const FIGHT_DISTANCE = 0.5;

/**
 * Two walkers fight: the stronger survives, weakened by the loser's strength;
 * equally strong walkers wipe each other out. Losers are left at strength 0.
 */
export function fight(a: Walker, b: Walker): void {
    const losses = Math.min(a.strength, b.strength);
    a.strength -= losses;
    b.strength -= losses;
}

/**
 * Let every pair of enemy walkers within FIGHT_DISTANCE fight, then remove the
 * dead. Walkers are bucketed by tile so only neighbours are compared. The
 * order is the walkers' array order, so results are deterministic.
 * Returns the walkers that survive.
 */
export function resolveWalkerFights(walkers: Walker[], mapSize: number): Walker[] {
    const buckets = new Map<number, Walker[]>();
    for (const w of walkers) {
        const key = w.tileY * mapSize + w.tileX;
        const list = buckets.get(key);
        if (list) list.push(w);
        else buckets.set(key, [w]);
    }

    for (const a of walkers) {
        if (a.strength <= 0) continue;
        for (let dy = -1; dy <= 1 && a.strength > 0; dy++) {
            for (let dx = -1; dx <= 1 && a.strength > 0; dx++) {
                const tx = a.tileX + dx;
                const ty = a.tileY + dy;
                if (tx < 0 || ty < 0 || tx >= mapSize || ty >= mapSize) continue;
                for (const b of buckets.get(ty * mapSize + tx) ?? []) {
                    if (b === a || b.tribe === a.tribe || b.strength <= 0) continue;
                    if (Math.hypot(a.x - b.x, a.y - b.y) >= FIGHT_DISTANCE) continue;
                    fight(a, b);
                    if (a.strength <= 0) break;
                }
            }
        }
    }

    return walkers.filter((w) => w.strength > 0);
}
