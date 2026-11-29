import { Heightmap, mulberry32 } from './heightmap';
import { Walker, isLandTile } from './walker';
import { Building, claimRadius } from './building';
import { BuildingLevel, buildingLevel } from './flatness';
import {
    MANA_PER_PERSON_PER_TICK, MAX_MANA, STARTING_MANA,
    type TerraformAction, type TerraformResult, applyTerraform, terraformCost,
} from './mana';

/** Ticks a newly released walker must wander before it may settle (10 ticks = 1 s). */
export const NEW_WALKER_SETTLE_DELAY = 30;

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
    /** The god's power, spent on terraforming. Fractional; show it rounded down. */
    mana = STARTING_MANA;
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
        this.updateBuildings();
        this.mana = Math.min(MAX_MANA, this.mana + this.settledPopulation * MANA_PER_PERSON_PER_TICK);
    }

    /** Everyone in the tribe: people in buildings plus people out walking. */
    get population(): number {
        let total = this.settledPopulation;
        for (const w of this.walkers) total += w.strength;
        return total;
    }

    /** People living in buildings. Only they generate mana. */
    get settledPopulation(): number {
        let total = 0;
        for (const b of this.buildings) total += b.population;
        return total;
    }

    /**
     * Raise or lower a corner, paying its cost in mana. The edit happens only if
     * it can be paid for in full; an edit that changes nothing costs nothing.
     */
    terraform(x: number, y: number, action: TerraformAction): TerraformResult {
        if (!this.heightmap.inBounds(x, y)) return { ok: false, cost: 0 };
        const cost = terraformCost(this.heightmap, x, y, action);
        if (cost > this.mana) return { ok: false, cost };
        applyTerraform(this.heightmap, x, y, action);
        this.mana -= cost;
        return { ok: true, cost };
    }

    /**
     * Each building first adapts to the land under it (it may be destroyed,
     * shrink or grow), then gains people, and sends half of them out as a
     * walker once it is full.
     */
    private updateBuildings(): void {
        let kept = 0;
        for (const building of this.buildings) {
            if (!this.adaptToLand(building)) continue; // destroyed
            building.grow();
            if (building.isFull) this.releaseWalker(building, building.releaseHalf());
            this.buildings[kept++] = building;
        }
        this.buildings.length = kept;
    }

    /**
     * Match the building's level to what the land now allows. Returns false if
     * the building was destroyed because its tile is no longer flat land.
     */
    private adaptToLand(building: Building): boolean {
        const allowed = buildingLevel(this.heightmap, building.tx, building.ty);
        if (allowed === building.level) return true;

        if (allowed === BuildingLevel.None) {
            // Everyone walks out (and drowns if the tile is now water).
            this.setClaim(building, 0);
            this.releaseWalker(building, building.population);
            return false;
        }

        if (allowed < building.level) {
            // Shrink: a smaller claim is always free. People who no longer fit walk out.
            this.resize(building, allowed);
            const excess = building.population - building.capacity;
            if (excess > 0) {
                building.population -= excess;
                this.releaseWalker(building, excess);
            }
            return true;
        }

        // Grow, as far as the neighbours' claims allow.
        const level = this.fittingLevel(building.tx, building.ty, allowed, building.id);
        if (level > building.level) this.resize(building, level);
        return true;
    }

    private resize(building: Building, level: BuildingLevel): void {
        this.setClaim(building, 0);
        building.level = level;
        this.setClaim(building, building.id);
    }

    /**
     * `people` leave the building as one walker starting on its tile. If that
     * tile is water they drown, and nobody is added.
     */
    private releaseWalker(building: Building, people: number): void {
        if (people <= 0 || !isLandTile(this.heightmap, building.tx, building.ty)) return;
        const walker = new Walker(this.nextWalkerId++, building.tx, building.ty, people);
        walker.settleDelay = NEW_WALKER_SETTLE_DELAY;
        this.walkers.push(walker);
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
     * there: it is removed and a building holding its people takes its place.
     */
    private settleWalkers(): void {
        let kept = 0;
        for (const walker of this.walkers) {
            if (walker.settleDelay > 0) {
                walker.settleDelay--;
                this.walkers[kept++] = walker;
                continue;
            }
            const atCentre = walker.x === walker.tileX + 0.5 && walker.y === walker.tileY + 0.5;
            if (atCentre && this.trySettle(walker.tileX, walker.tileY, walker.strength)) continue;
            this.walkers[kept++] = walker;
        }
        this.walkers.length = kept;
    }

    /** Build on (tx, ty) if possible. Returns whether a building was placed. */
    private trySettle(tx: number, ty: number, people: number): boolean {
        const level = this.fittingLevel(tx, ty, buildingLevel(this.heightmap, tx, ty));
        if (level === BuildingLevel.None) return false;

        const building = new Building(this.nextBuildingId++, tx, ty, level, people);
        this.buildings.push(building);
        this.setClaim(building, building.id);
        return true;
    }

    /**
     * The largest level up to `wanted` whose claim around (tx, ty) doesn't
     * overlap any other building's claim. `self` is the building being resized,
     * whose own claim doesn't count. None if even the tile itself is taken.
     */
    private fittingLevel(tx: number, ty: number, wanted: BuildingLevel, self = 0): BuildingLevel {
        for (let level = wanted; level > BuildingLevel.None; level--) {
            if (this.isClaimFree(tx, ty, claimRadius(level), self)) return level;
        }
        return BuildingLevel.None;
    }

    private isClaimFree(tx: number, ty: number, radius: number, self = 0): boolean {
        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const owner = this.claimAt(tx + dx, ty + dy);
                if (owner !== 0 && owner !== self) return false;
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
