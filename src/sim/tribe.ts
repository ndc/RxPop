import { STARTING_MANA } from './mana';
import { RAID_AFTER_TICKS, RAID_RANGE } from './combat';

/** Index of a tribe in `World.tribes`. */
export type TribeId = number;

/** The human player's tribe in a single-player game (an online game may give you another). */
export const PLAYER: TribeId = 0;
/** The first computer-controlled rival. */
export const RIVAL: TribeId = 1;

/**
 * Who makes a tribe's decisions. An AI names the persona that sets its style of
 * play (personas are defined with the AI itself). A script tribe is played by
 * JavaScript `source` run by the script host (src/script/host.ts).
 */
export type Controller =
    | { kind: 'human' }
    | { kind: 'ai'; persona: string }
    | { kind: 'script'; source: string };

/**
 * How a tribe's people behave, set by its god (see World.setPolicy):
 * - `raidAfter`: ticks a walker goes without a home before it raids
 * - `raidRange`: how far (in tiles) raiders look for enemy buildings; 0 never
 *   looks further than the tile it stands on
 * - `releaseShare`: the share of its people a full building sends out
 */
export interface TribePolicy {
    raidAfter: number;
    raidRange: number;
    releaseShare: number;
}

export const DEFAULT_POLICY: Readonly<TribePolicy> = Object.freeze({
    raidAfter: RAID_AFTER_TICKS,
    raidRange: RAID_RANGE,
    releaseShare: 0.5,
});

/** The lowest and highest value of each policy setting. */
export const POLICY_LIMITS: Readonly<Record<keyof TribePolicy, readonly [number, number]>> = Object.freeze({
    raidAfter: [10, 600],
    raidRange: [0, 32],
    releaseShare: [0.25, 0.75],
});

/**
 * `policy` with the valid settings in `changes` applied, each clamped to
 * POLICY_LIMITS (tick and tile counts rounded). Anything else in `changes`
 * is ignored. `changed` says whether any setting was given.
 */
export function applyPolicy(policy: TribePolicy, changes: unknown): { policy: TribePolicy; changed: boolean } {
    const next = { ...policy };
    let changed = false;
    if (typeof changes !== 'object' || changes === null) return { policy: next, changed };
    for (const key of Object.keys(POLICY_LIMITS) as Array<keyof TribePolicy>) {
        if (!Object.hasOwn(changes, key)) continue;
        const value = (changes as Record<string, unknown>)[key];
        if (typeof value !== 'number' || !Number.isFinite(value)) continue;
        const [min, max] = POLICY_LIMITS[key];
        const whole = key === 'releaseShare' ? value : Math.round(value);
        next[key] = Math.min(max, Math.max(min, whole));
        changed = true;
    }
    return { policy: next, changed };
}

/** Per-tribe state that isn't stored on its walkers and buildings. */
export class TribeState {
    /** The tribe's god's power, spent on terraforming. Fractional; show it rounded down. */
    mana = STARTING_MANA;
    /** Tile the tribe's walkers gather at (see the Beacon power), or null. */
    beacon: { tx: number; ty: number } | null = null;
    /** How the tribe's people behave (see TribePolicy). */
    policy: TribePolicy = { ...DEFAULT_POLICY };

    constructor(
        readonly id: TribeId,
        readonly controller: Controller,
    ) {}
}
