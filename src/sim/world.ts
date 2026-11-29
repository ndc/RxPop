import { Heightmap, mulberry32 } from './heightmap';

/**
 * All simulation state in one place. Advanced only by `step()`, one fixed tick
 * at a time, and uses its own seeded random numbers so a game can be replayed
 * exactly from the same seed and inputs.
 */
export class World {
    readonly heightmap: Heightmap;
    /** Number of ticks run so far. */
    tick = 0;
    /** Seeded random source for everything in the simulation. Never use Math.random in sim code. */
    readonly random: () => number;

    constructor(heightmap: Heightmap, seed: number) {
        this.heightmap = heightmap;
        this.random = mulberry32(seed);
    }

    /** Advance the simulation by one tick. */
    step(): void {
        this.tick++;
    }
}
