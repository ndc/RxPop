import { describe, expect, it } from 'vitest';
import { Heightmap } from './heightmap';
import { BuildingLevel, buildingLevel, flatHeight, isFlatTile } from './flatness';

/**
 * Raise every corner in [x0..x1] × [y0..y1] by `times` steps, making a plateau of
 * flat tiles x0..x1-1 × y0..y1-1, with slopes falling away around it.
 */
function plateau(map: Heightmap, x0: number, y0: number, x1: number, y1: number, times = 1): Heightmap {
    for (let t = 0; t < times; t++) {
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) map.raise(x, y);
        }
    }
    return map;
}

describe('flatHeight / isFlatTile', () => {
    it('is null for water', () => {
        const map = new Heightmap(8);
        expect(flatHeight(map, 3, 3)).toBeNull();
        expect(isFlatTile(map, 3, 3)).toBe(false);
    });

    it('is null for a sloped tile', () => {
        const map = new Heightmap(8);
        map.raise(3, 3);
        expect(isFlatTile(map, 3, 3)).toBe(false);
    });

    it('gives the height of a flat land tile', () => {
        const map = plateau(new Heightmap(8), 2, 2, 5, 5, 2);
        expect(flatHeight(map, 3, 3)).toBe(2);
    });

    it('is null outside the map', () => {
        const map = plateau(new Heightmap(4), 0, 0, 4, 4);
        expect(flatHeight(map, -1, 0)).toBeNull();
        expect(flatHeight(map, 4, 0)).toBeNull();
    });
});

describe('buildingLevel', () => {
    it('is None on water and slopes', () => {
        const map = new Heightmap(10);
        expect(buildingLevel(map, 4, 4)).toBe(BuildingLevel.None);
        map.raise(4, 4);
        expect(buildingLevel(map, 4, 4)).toBe(BuildingLevel.None);
    });

    it('is a Hut on a lone flat tile', () => {
        const map = plateau(new Heightmap(10), 4, 4, 5, 5); // just tile (4,4)
        expect(buildingLevel(map, 4, 4)).toBe(BuildingLevel.Hut);
    });

    it('is a House with at least 5 flat tiles in the 3×3', () => {
        // Flat tiles x 3..5, y 4..5: 6 of the 9 around (4,4).
        const map = plateau(new Heightmap(10), 3, 4, 6, 6);
        expect(buildingLevel(map, 4, 4)).toBe(BuildingLevel.House);
    });

    it('stays a Hut with only 4 flat tiles in the 3×3', () => {
        // Flat tiles x 4..5, y 4..5: 4 of the 9 around (4,4).
        const map = plateau(new Heightmap(10), 4, 4, 6, 6);
        expect(buildingLevel(map, 4, 4)).toBe(BuildingLevel.Hut);
    });

    it('is a Manor when the whole 3×3 is flat', () => {
        const map = plateau(new Heightmap(10), 3, 3, 6, 6); // tiles 3..5
        expect(buildingLevel(map, 4, 4)).toBe(BuildingLevel.Manor);
    });

    it('is a Castle when the whole 5×5 is flat', () => {
        const map = plateau(new Heightmap(10), 2, 2, 7, 7); // tiles 2..6
        expect(buildingLevel(map, 4, 4)).toBe(BuildingLevel.Castle);
    });

    it('works the same on higher ground', () => {
        const map = plateau(new Heightmap(12), 3, 3, 8, 8, 3);
        expect(flatHeight(map, 5, 5)).toBe(3);
        expect(buildingLevel(map, 5, 5)).toBe(BuildingLevel.Castle);
    });

    it('cannot be a Castle when the 5×5 runs off the map', () => {
        const map = plateau(new Heightmap(6), 0, 0, 6, 6); // the whole map is flat
        expect(buildingLevel(map, 1, 1)).toBe(BuildingLevel.Manor);
        expect(buildingLevel(map, 2, 2)).toBe(BuildingLevel.Castle);
    });
});
