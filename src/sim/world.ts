import { Heightmap, mulberry32 } from './heightmap';
import { Walker, isLandTile } from './walker';
import { Building, claimRadius } from './building';
import { BuildingLevel, buildingLevel } from './flatness';

/**
 * All simulation state in one place. Advanced only by `step()`, one fixed tick
 * at a time, and uses its own seeded random numbers so a game can be replayed
 * exactly from the same seed and inputs.
 */
export class World {
    readonly heightmap: Heightmap;
    readonly walkers: Walker[] = [];
    readonly buildings: Building[] = [];
    /** Number of ticks run so far. */
    tick = 0;
    /** Seeded random source for everything in the simulation. Never use Math.random in sim code. */
    readonly random: () => number;
    private nextWalkerId = 1;
    private nextBuildingId = 1;
    /** Id of the building claiming each tile, 0 for none. Indexed ty * size + tx. */
    private readonly claims: Int32Array;

    constructor(heightmap: Heightmap, seed: number) {
        this.heightmap = heightmap;
        this.random = mulberry32(seed);
        this.claims = new Int32Array(heightmap.size * heightmap.size);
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

    /** Id of the building claiming tile (tx, ty), or 0 if unclaimed or off the map. */
    claimAt(tx: number, ty: number): number {
        const size = this.heightmap.size;
        if (tx < 0 || ty < 0 || tx >= size || ty >= size) return 0;
        return this.claims[ty * size + tx];
    }

    /** Advance the simulation by one tick. */
    step(): void {
        this.tick++;
        for (const walker of this.walkers) walker.step(this.heightmap, this.random);
        this.drownWalkers();
        this.settleWalkers();
    }

    /** Remove walkers standing on a tile that is no longer land. */
    private drownWalkers(): void {
        let kept = 0;
        for (const walker of this.walkers) {
            if (isLandTile(this.heightmap, walker.tileX, walker.tileY)) this.walkers[kept++] = walker;
        }
        this.walkers.length = kept;
    }

    /**
     * A walker standing at the centre of a tile where a building fits settles
     * there: it is removed and a building with one person takes its place.
     */
    private settleWalkers(): void {
        let kept = 0;
        for (const walker of this.walkers) {
            const atCentre = walker.x === walker.tileX + 0.5 && walker.y === walker.tileY + 0.5;
            if (atCentre && this.trySettle(walker.tileX, walker.tileY)) continue;
            this.walkers[kept++] = walker;
        }
        this.walkers.length = kept;
    }

    /** Build on (tx, ty) if possible. Returns whether a building was placed. */
    private trySettle(tx: number, ty: number): boolean {
        const level = this.fittingLevel(tx, ty, buildingLevel(this.heightmap, tx, ty));
        if (level === BuildingLevel.None) return false;

        const building = new Building(this.nextBuildingId++, tx, ty, level);
        this.buildings.push(building);
        this.setClaim(building, building.id);
        return true;
    }

    /**
     * The largest level up to `wanted` whose claim around (tx, ty) doesn't
     * overlap any other building's claim. None if even the tile itself is taken.
     */
    private fittingLevel(tx: number, ty: number, wanted: BuildingLevel): BuildingLevel {
        for (let level = wanted; level > BuildingLevel.None; level--) {
            if (this.isClaimFree(tx, ty, claimRadius(level))) return level;
        }
        return BuildingLevel.None;
    }

    private isClaimFree(tx: number, ty: number, radius: number): boolean {
        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                if (this.claimAt(tx + dx, ty + dy) !== 0) return false;
            }
        }
        return true;
    }

    /** Write `id` (or 0 to release) over the building's claim area. */
    private setClaim(building: Building, id: number): void {
        const size = this.heightmap.size;
        const radius = claimRadius(building.level);
        for (let y = building.ty - radius; y <= building.ty + radius; y++) {
            for (let x = building.tx - radius; x <= building.tx + radius; x++) {
                if (x >= 0 && y >= 0 && x < size && y < size) this.claims[y * size + x] = id;
            }
        }
    }
}
