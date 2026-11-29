import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland, mulberry32 } from './heightmap';
import { Walker, isLandTile } from './walker';
import { World } from './world';

/** A flat square plateau of land at height 1, `inset` tiles in from each edge. */
function plateau(size: number, inset: number): Heightmap {
    const map = new Heightmap(size);
    for (let y = inset; y <= size - inset; y++) {
        for (let x = inset; x <= size - inset; x++) map.raise(x, y);
    }
    return map;
}

describe('isLandTile', () => {
    it('needs all four corners above sea level', () => {
        const map = new Heightmap(4);
        map.raise(1, 1);
        expect(isLandTile(map, 1, 1)).toBe(false); // only one corner raised
        map.raise(2, 1);
        map.raise(1, 2);
        map.raise(2, 2);
        expect(isLandTile(map, 1, 1)).toBe(true);
    });

    it('is false outside the map', () => {
        const map = plateau(4, 0);
        expect(isLandTile(map, -1, 0)).toBe(false);
        expect(isLandTile(map, 4, 0)).toBe(false);
    });
});

describe('Walker', () => {
    it('walks around on land', () => {
        const map = plateau(10, 2);
        const walker = new Walker(1, 4, 4);
        const rand = mulberry32(5);
        const visited = new Set<string>();
        for (let i = 0; i < 500; i++) {
            walker.step(map, rand);
            visited.add(`${walker.tileX},${walker.tileY}`);
        }
        expect(visited.size).toBeGreaterThan(5);
    });

    it('never steps into water', () => {
        const map = generateIsland(32, 3);
        const world = new World(map, 3);
        expect(world.spawnWalkers(20)).toBe(20);
        for (let tick = 0; tick < 1000; tick++) {
            world.step();
            for (const w of world.walkers) {
                expect(isLandTile(map, w.tileX, w.tileY), `walker ${w.id} at tick ${tick}`).toBe(true);
            }
        }
    });

    it('stays put on a one-tile island', () => {
        const map = new Heightmap(4);
        for (const [x, y] of [[1, 1], [2, 1], [1, 2], [2, 2]]) map.raise(x, y);
        const walker = new Walker(1, 1, 1);
        const rand = mulberry32(1);
        for (let i = 0; i < 200; i++) walker.step(map, rand);
        expect([walker.x, walker.y]).toEqual([1.5, 1.5]);
    });

    it('records where it was at the start of each tick', () => {
        const map = plateau(10, 2);
        const walker = new Walker(1, 4, 4);
        const rand = mulberry32(2);
        for (let i = 0; i < 50; i++) {
            const [x, y] = [walker.x, walker.y];
            walker.step(map, rand);
            expect([walker.prevX, walker.prevY]).toEqual([x, y]);
        }
    });
});

describe('World walkers', () => {
    it('spawns walkers only on land', () => {
        const world = new World(generateIsland(32, 9), 9);
        world.spawnWalkers(30);
        for (const w of world.walkers) expect(isLandTile(world.heightmap, w.tileX, w.tileY)).toBe(true);
    });

    it('spawns nobody when there is no land', () => {
        const world = new World(new Heightmap(8), 1);
        expect(world.spawnWalkers(5)).toBe(0);
        expect(world.walkers).toHaveLength(0);
    });

    it('replays exactly from the same seed', () => {
        const run = () => {
            const world = new World(generateIsland(32, 4), 4);
            world.spawnWalkers(10);
            for (let i = 0; i < 300; i++) world.step();
            return world.walkers.map((w) => [w.x, w.y]);
        };
        expect(run()).toEqual(run());
    });
});
