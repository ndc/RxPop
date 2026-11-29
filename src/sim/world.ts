import { Heightmap, mulberry32 } from './heightmap';
import { Walker, isLandTile } from './walker';

/**
 * All simulation state in one place. Advanced only by `step()`, one fixed tick
 * at a time, and uses its own seeded random numbers so a game can be replayed
 * exactly from the same seed and inputs.
 */
export class World {
    readonly heightmap: Heightmap;
    readonly walkers: Walker[] = [];
    /** Number of ticks run so far. */
    tick = 0;
    /** Seeded random source for everything in the simulation. Never use Math.random in sim code. */
    readonly random: () => number;
    private nextWalkerId = 1;

    constructor(heightmap: Heightmap, seed: number) {
        this.heightmap = heightmap;
        this.random = mulberry32(seed);
    }

    /**
     * Place up to `count` walkers on random land tiles. Returns how many were
     * placed; fewer if there is little or no land.
     */
    spawnWalkers(count: number): number {
        const size = this.heightmap.size;
        let placed = 0;
        for (let attempt = 0; placed < count && attempt < count * 100; attempt++) {
            const tx = Math.floor(this.random() * size);
            const ty = Math.floor(this.random() * size);
            if (!isLandTile(this.heightmap, tx, ty)) continue;
            this.walkers.push(new Walker(this.nextWalkerId++, tx, ty));
            placed++;
        }
        return placed;
    }

    /** Advance the simulation by one tick. */
    step(): void {
        this.tick++;
        for (const walker of this.walkers) walker.step(this.heightmap, this.random);
        this.drownWalkers();
    }

    /** Remove walkers standing on a tile that is no longer land. Returns how many drowned. */
    private drownWalkers(): number {
        const before = this.walkers.length;
        let kept = 0;
        for (const walker of this.walkers) {
            if (isLandTile(this.heightmap, walker.tileX, walker.tileY)) this.walkers[kept++] = walker;
        }
        this.walkers.length = kept;
        return before - kept;
    }
}
