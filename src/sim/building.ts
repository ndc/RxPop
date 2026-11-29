import { BuildingLevel } from './flatness';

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

/** A settlement on one tile. Created when a walker settles on flat land. */
export class Building {
    /** People living here. */
    population = 1;

    constructor(
        readonly id: number,
        readonly tx: number,
        readonly ty: number,
        public level: BuildingLevel,
    ) {}
}
