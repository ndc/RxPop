import type { Heightmap } from './heightmap';

/** Building levels: 0 = can't build, then hut, house, manor, castle. */
export enum BuildingLevel {
    None = 0,
    Hut = 1,
    House = 2,
    Manor = 3,
    Castle = 4,
}

/** Minimum flat tiles (of 9) in the surrounding 3×3 for a house. */
const HOUSE_MIN_FLAT = 5;

/**
 * Height of a tile if it is flat land (all four corners equal and above sea
 * level), otherwise null. Tiles outside the map are never flat.
 */
export function flatHeight(map: Heightmap, tx: number, ty: number): number | null {
    if (tx < 0 || ty < 0 || tx >= map.size || ty >= map.size) return null;
    const h = map.get(tx, ty);
    if (h === 0) return null;
    if (map.get(tx + 1, ty) !== h || map.get(tx, ty + 1) !== h || map.get(tx + 1, ty + 1) !== h) return null;
    return h;
}

export function isFlatTile(map: Heightmap, tx: number, ty: number): boolean {
    return flatHeight(map, tx, ty) !== null;
}

/** Number of flat tiles at height `h` in the square of the given radius around (tx, ty). */
function countFlatAround(map: Heightmap, tx: number, ty: number, radius: number, h: number): number {
    let count = 0;
    for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
            if (flatHeight(map, tx + dx, ty + dy) === h) count++;
        }
    }
    return count;
}

/**
 * The biggest building the land allows on tile (tx, ty):
 *   Hut    the tile itself is flat
 *   House  at least 5 of the surrounding 3×3 tiles are flat
 *   Manor  the whole 3×3 is flat
 *   Castle the whole 5×5 is flat
 * Flat neighbours always share the centre's height (they share corners with it),
 * but the height is checked anyway so the rule reads plainly.
 */
export function buildingLevel(map: Heightmap, tx: number, ty: number): BuildingLevel {
    const h = flatHeight(map, tx, ty);
    if (h === null) return BuildingLevel.None;

    const flat3 = countFlatAround(map, tx, ty, 1, h);
    if (flat3 === 9) {
        return countFlatAround(map, tx, ty, 2, h) === 25 ? BuildingLevel.Castle : BuildingLevel.Manor;
    }
    return flat3 >= HOUSE_MIN_FLAT ? BuildingLevel.House : BuildingLevel.Hut;
}
