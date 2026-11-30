import { BuildingLevel } from './flatness';
import { PLAYER, type TribeId } from './tribe';
import type { BuildingSnapshot } from './snapshot';

/**
 * How far (in tiles) a building's claim reaches from its own tile. Claimed
 * tiles can't hold another building, so bigger buildings need more room.
 */
export function claimRadius(level: BuildingLevel): number {
    switch (level) {
        case BuildingLevel.None: return -1; // claims nothing
        case BuildingLevel.Hut: return 0;
        case BuildingLevel.House:
        case BuildingLevel.Manor: return 1;
        case BuildingLevel.Castle: return 2;
    }
}

/** Most people a building of this level holds. When full, some move out. */
export function capacity(level: BuildingLevel): number {
    switch (level) {
        case BuildingLevel.None: return 0;
        case BuildingLevel.Hut: return 4;
        case BuildingLevel.House: return 10;
        case BuildingLevel.Manor: return 20;
        case BuildingLevel.Castle: return 40;
    }
}

/** Ticks between births. Bigger buildings grow faster (10 ticks = 1 s). */
export function growthInterval(level: BuildingLevel): number {
    switch (level) {
        case BuildingLevel.None: return Infinity;
        case BuildingLevel.Hut: return 80;
        case BuildingLevel.House: return 60;
        case BuildingLevel.Manor: return 40;
        case BuildingLevel.Castle: return 30;
    }
}

/** A settlement on one tile. Created when a walker settles on flat land. */
export class Building {
    /** Ticks since the last birth. */
    private growthTimer = 0;

    constructor(
        readonly id: number,
        readonly tx: number,
        readonly ty: number,
        public level: BuildingLevel,
        /** People living here. */
        public population = 1,
        /** Owning tribe. Changes when the building is captured. */
        public tribe: TribeId = PLAYER,
    ) {}

    /** Everything about this building as plain data (for saving). */
    toSnapshot(): BuildingSnapshot {
        return {
            id: this.id, tribe: this.tribe, tx: this.tx, ty: this.ty,
            level: this.level, population: this.population, growthTimer: this.growthTimer,
        };
    }

    /** A building exactly as it was when `toSnapshot` was taken. */
    static fromSnapshot(s: BuildingSnapshot): Building {
        const b = new Building(s.id, s.tx, s.ty, s.level, s.population, s.tribe);
        b.growthTimer = s.growthTimer;
        return b;
    }

    get capacity(): number {
        return capacity(this.level);
    }

    get isFull(): boolean {
        return this.population >= this.capacity;
    }

    /** Advance one tick: a new person is born every growth interval, up to capacity. */
    grow(): void {
        if (this.isFull) return;
        this.growthTimer++;
        if (this.growthTimer >= growthInterval(this.level)) {
            this.growthTimer = 0;
            this.population++;
        }
    }

    /** Send half the people (rounded down) out. Returns how many left. */
    releaseHalf(): number {
        return this.release(0.5);
    }

    /** Send `share` of the people (rounded down) out. Returns how many left. */
    release(share: number): number {
        const leaving = Math.floor(this.population * share);
        this.population -= leaving;
        return leaving;
    }
}
