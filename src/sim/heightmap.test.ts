import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland, mulberry32 } from './heightmap';

/** Returns a description of the first broken rule, or null if the map is valid. */
function findViolation(map: Heightmap): string | null {
    for (let y = 0; y < map.corners; y++) {
        for (let x = 0; x < map.corners; x++) {
            const h = map.get(x, y);
            if (h < 0 || h > map.maxHeight) return `(${x},${y}) out of range: ${h}`;
            for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
                const nx = x + dx;
                const ny = y + dy;
                if (!map.inBounds(nx, ny)) continue;
                const d = Math.abs(h - map.get(nx, ny));
                if (d > 1) return `(${x},${y})-(${nx},${ny}) differ by ${d}`;
            }
        }
    }
    return null;
}

describe('Heightmap', () => {
    it('starts flat at sea level with size + 1 corners per side', () => {
        const map = new Heightmap(4);
        expect(map.corners).toBe(5);
        for (let y = 0; y < 5; y++) {
            for (let x = 0; x < 5; x++) expect(map.get(x, y)).toBe(0);
        }
    });

    it('raising once lifts only that corner', () => {
        const map = new Heightmap(4);
        expect(map.raise(2, 2)).toBe(1);
        expect(map.get(2, 2)).toBe(1);
        expect(map.get(1, 1)).toBe(0);
        expect(map.get(3, 2)).toBe(0);
    });

    it('raising repeatedly builds a square pyramid', () => {
        const map = new Heightmap(8);
        for (let i = 0; i < 3; i++) map.raise(4, 4);
        expect(map.get(4, 4)).toBe(3);
        expect(map.get(3, 3)).toBe(2); // diagonal ring 1
        expect(map.get(4, 2)).toBe(1); // ring 2
        expect(map.get(6, 6)).toBe(1); // diagonal ring 2
        expect(map.get(4, 1)).toBe(0); // ring 3
        expect(findViolation(map)).toBeNull();
    });

    it('lowering digs back down symmetrically', () => {
        const map = new Heightmap(8);
        for (let i = 0; i < 3; i++) map.raise(4, 4);
        for (let i = 0; i < 3; i++) map.lower(4, 4);
        expect(map.get(4, 4)).toBe(0);
        expect(map.get(3, 3)).toBe(1);
        expect(findViolation(map)).toBeNull();
    });

    it('works on corners and edges of the grid', () => {
        const map = new Heightmap(4);
        for (let i = 0; i < 3; i++) map.raise(0, 0);
        for (let i = 0; i < 2; i++) map.raise(4, 2);
        expect(map.get(0, 0)).toBe(3);
        expect(map.get(4, 2)).toBe(2);
        expect(findViolation(map)).toBeNull();
    });

    it('never lowers below sea level', () => {
        const map = new Heightmap(4);
        expect(map.lower(2, 2)).toBe(0);
        expect(map.get(2, 2)).toBe(0);
    });

    it('never raises above maxHeight', () => {
        const map = new Heightmap(4, 2);
        map.raise(2, 2);
        map.raise(2, 2);
        expect(map.raise(2, 2)).toBe(0);
        expect(map.get(2, 2)).toBe(2);
    });

    it('rejects out-of-bounds corners', () => {
        const map = new Heightmap(4);
        expect(() => map.raise(5, 0)).toThrow(RangeError);
        expect(() => map.get(-1, 0)).toThrow(RangeError);
    });

    it('reports how many corners each edit changed', () => {
        const map = new Heightmap(8);
        expect(map.raise(4, 4)).toBe(1); // just the corner
        expect(map.raise(4, 4)).toBe(9); // corner + ring of 8
        expect(map.raise(4, 4)).toBe(25); // corner + rings of 8 and 16
        expect(map.lower(4, 4)).toBe(1); // a dimple: neighbours are already within 1
    });

    it('change counts match the corners that actually moved', () => {
        const rand = mulberry32(77);
        const map = new Heightmap(12);
        for (let i = 0; i < 500; i++) {
            const before = map.clone();
            const x = Math.floor(rand() * map.corners);
            const y = Math.floor(rand() * map.corners);
            const count = rand() < 0.6 ? map.raise(x, y) : map.lower(x, y);
            let moved = 0;
            for (let cy = 0; cy < map.corners; cy++) {
                for (let cx = 0; cx < map.corners; cx++) if (map.get(cx, cy) !== before.get(cx, cy)) moved++;
            }
            expect(count).toBe(moved);
        }
    });

    it('clone is an independent copy', () => {
        const map = generateIsland(16, 3);
        const copy = map.clone();
        expect(copy.get(8, 8)).toBe(map.get(8, 8));
        copy.raise(8, 8);
        expect(copy.get(8, 8)).not.toBe(map.get(8, 8));
        expect(copy.maxHeight).toBe(map.maxHeight);
    });

    it('keeps the slope rule after many random edits', () => {
        const rand = mulberry32(1234);
        const map = new Heightmap(16);
        for (let i = 0; i < 2000; i++) {
            const x = Math.floor(rand() * map.corners);
            const y = Math.floor(rand() * map.corners);
            if (rand() < 0.6) map.raise(x, y);
            else map.lower(x, y);
        }
        expect(findViolation(map)).toBeNull();
    });
});

describe('generateIsland', () => {
    it('is deterministic for a given seed', () => {
        const a = generateIsland(32, 42);
        const b = generateIsland(32, 42);
        for (let y = 0; y < a.corners; y++) {
            for (let x = 0; x < a.corners; x++) expect(a.get(x, y)).toBe(b.get(x, y));
        }
    });

    it('makes valid land surrounded by sea', () => {
        const map = generateIsland(32, 7);
        expect(findViolation(map)).toBeNull();

        let land = 0;
        for (let y = 0; y < map.corners; y++) {
            for (let x = 0; x < map.corners; x++) {
                if (map.get(x, y) > 0) land++;
                const onBorder = x === 0 || y === 0 || x === map.size || y === map.size;
                if (onBorder) expect(map.get(x, y)).toBe(0);
            }
        }
        expect(land).toBeGreaterThan(map.corners * map.corners * 0.1);
    });
});
