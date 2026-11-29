import type { Walker } from './walker';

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
