import { describe, expect, it } from 'vitest';
import { generateIsland } from './heightmap';
import { MAP_KINDS, generateMap, isMapKind, landComponents } from './mapgen';

const SIZES = [32, 48, 64];
const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);

describe('generateMap', () => {
    it('continent is the classic single island', () => {
        expect(generateMap('continent', 32, 9).toArray()).toEqual(generateIsland(32, 9).toArray());
    });

    for (const kind of MAP_KINDS) {
        describe(kind, () => {
            it('is deterministic for a given seed', () => {
                expect(generateMap(kind, 48, 42).toArray()).toEqual(generateMap(kind, 48, 42).toArray());
                expect(generateMap(kind, 48, 42).toArray()).not.toEqual(generateMap(kind, 48, 43).toArray());
            });

            it('keeps the slope rule and a sea-level border', () => {
                for (const size of SIZES) {
                    const map = generateMap(kind, size, 7);
                    for (let y = 0; y < map.corners; y++) {
                        for (let x = 0; x < map.corners; x++) {
                            const h = map.get(x, y);
                            if (x === 0 || y === 0 || x === size || y === size) expect(h).toBe(0);
                            for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
                                if (map.inBounds(x + dx, y + dy)) expect(Math.abs(h - map.get(x + dx, y + dy))).toBeLessThanOrEqual(1);
                            }
                        }
                    }
                }
            });

            it('leaves a big piece of connected land that spans the map', () => {
                for (const size of SIZES) {
                    for (const seed of SEEDS) {
                        const [main] = landComponents(generateMap(kind, size, seed));
                        const xs = main.map((i) => i % size);
                        const ys = main.map((i) => Math.floor(i / size));
                        const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
                        // Enough room for two tribes to start well apart.
                        expect(main.length).toBeGreaterThan(size * size * 0.05);
                        expect(span).toBeGreaterThan(size * 0.4);
                    }
                }
            });
        });
    }

    it('an archipelago has several islands', () => {
        let total = 0;
        for (const size of SIZES) {
            for (const seed of SEEDS) {
                const islands = landComponents(generateMap('archipelago', size, seed)).length;
                expect(islands).toBeGreaterThanOrEqual(2);
                total += islands;
            }
        }
        expect(total / (SIZES.length * SEEDS.length)).toBeGreaterThanOrEqual(3.5);
    });

    it('a lagoon has open water in the middle', () => {
        for (const seed of SEEDS) {
            const map = generateMap('lagoon', 48, seed);
            expect(map.get(24, 24)).toBe(0);
        }
    });
});

describe('landComponents', () => {
    it('finds none on an empty sea', () => {
        expect(landComponents(generateMap('continent', 4, 1))).toEqual([]);
    });

    it('returns the biggest piece first', () => {
        const parts = landComponents(generateMap('archipelago', 64, 3));
        for (let i = 1; i < parts.length; i++) expect(parts[i - 1].length).toBeGreaterThanOrEqual(parts[i].length);
    });
});

describe('isMapKind', () => {
    it('accepts the known kinds only', () => {
        expect(isMapKind('lagoon')).toBe(true);
        expect(isMapKind('moon')).toBe(false);
        expect(isMapKind(undefined)).toBe(false);
    });
});
