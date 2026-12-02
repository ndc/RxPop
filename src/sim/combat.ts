import type { Walker } from './walker';
import type { Building } from './building';
import type { TribeId, TribePolicy } from './tribe';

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
/** A walker homeless for this many ticks (10 ticks = 1 s) goes raiding. */
export const RAID_AFTER_TICKS = 50;
/** Raiders only go after enemy buildings at most this many tiles away. */
export const RAID_RANGE = 12;
/** How often (in ticks) raiders re-pick their target. */
export const RAID_RETARGET_TICKS = 10;
const DEFAULT_RAIDING = { raidAfter: RAID_AFTER_TICKS, raidRange: RAID_RANGE };

/**
 * Point every walker that has been homeless for RAID_AFTER_TICKS at the
 * nearest enemy building within RAID_RANGE (measured in tiles, diagonals
 * counting as one). Walkers with no enemy in range, or not yet raiding,
 * stop seeking and wander. Ties go to the first building in the list.
 * Walkers under their god's order are left alone. `policyOf` gives each
 * tribe's own raidAfter and raidRange (see TribePolicy).
 */
export function chooseRaidTargets(
    walkers: Walker[],
    buildings: Building[],
    policyOf: (tribe: TribeId) => Pick<TribePolicy, 'raidAfter' | 'raidRange'> = () => DEFAULT_RAIDING,
): void {
    for (const w of walkers) {
        const policy = policyOf(w.tribe);
        if (w.homelessTicks < policy.raidAfter || w.isOrdered) continue;
        let target: Building | null = null;
        let best = policy.raidRange + 1;
        for (const b of buildings) {
            if (b.tribe === w.tribe) continue;
            const d = Math.max(Math.abs(b.tx - w.tileX), Math.abs(b.ty - w.tileY));
            if (d < best) {
                best = d;
                target = b;
            }
        }
        if (target) w.seek(target.tx, target.ty);
        else w.stopSeeking();
    }
}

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
export function resolveWalkerFights(
    walkers: Walker[],
    mapSize: number,
    onFight?: (a: Walker, b: Walker) => void,
): Walker[] {
    const buckets = new Map<number, Walker[]>();
    for (const w of walkers) {
        if (w.isDrowning) continue; // too busy keeping afloat to fight
        const key = w.tileY * mapSize + w.tileX;
        const list = buckets.get(key);
        if (list) list.push(w);
        else buckets.set(key, [w]);
    }

    for (const a of walkers) {
        if (a.strength <= 0 || a.isDrowning) continue;
        for (let dy = -1; dy <= 1 && a.strength > 0; dy++) {
            for (let dx = -1; dx <= 1 && a.strength > 0; dx++) {
                const tx = a.tileX + dx;
                const ty = a.tileY + dy;
                if (tx < 0 || ty < 0 || tx >= mapSize || ty >= mapSize) continue;
                for (const b of buckets.get(ty * mapSize + tx) ?? []) {
                    if (b === a || b.tribe === a.tribe || b.strength <= 0) continue;
                    // Squared distances: exact in every JavaScript engine (Math.hypot is not), so online players agree.
                    const ddx = a.x - b.x;
                    const ddy = a.y - b.y;
                    if (ddx * ddx + ddy * ddy >= FIGHT_DISTANCE * FIGHT_DISTANCE) continue;
                    onFight?.(a, b);
                    fight(a, b);
                    if (a.strength <= 0) break;
                }
            }
        }
    }

    return walkers.filter((w) => w.strength > 0);
}
