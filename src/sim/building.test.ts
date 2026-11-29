import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland } from './heightmap';
import { BuildingLevel } from './flatness';
import { claimRadius } from './building';
import { Walker } from './walker';
import { World } from './world';

/** Raise every corner in [x0..x1] × [y0..y1] once: flat tiles x0..x1-1 × y0..y1-1. */
function plateau(size: number, x0: number, y0: number, x1: number, y1: number): Heightmap {
    const map = new Heightmap(size);
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) map.raise(x, y);
    }
    return map;
}

function worldWithWalkers(map: Heightmap, ...tiles: Array<[number, number]>): World {
    const world = new World(map, 1);
    tiles.forEach(([tx, ty], i) => world.walkers.push(new Walker(i + 1, tx, ty)));
    return world;
}

describe('settling', () => {
    it('turns a walker on flat land into a hut with one person', () => {
        const world = worldWithWalkers(plateau(10, 4, 4, 5, 5), [4, 4]);
        world.step();
        expect(world.walkers).toHaveLength(0);
        expect(world.buildings).toHaveLength(1);
        const [b] = world.buildings;
        expect([b.tx, b.ty, b.level, b.population]).toEqual([4, 4, BuildingLevel.Hut, 1]);
    });

    it('builds as big as the flat land allows', () => {
        const world = worldWithWalkers(plateau(12, 2, 2, 9, 9), [5, 5]);
        world.step();
        expect(world.buildings[0].level).toBe(BuildingLevel.Castle);
    });

    it('does not settle on a slope', () => {
        const map = new Heightmap(10);
        // A little peak: tile (4,4) has corners 2,1,1,1, so it is land but not flat.
        for (let i = 0; i < 2; i++) map.raise(4, 4);
        const world = worldWithWalkers(map, [4, 4]);
        world.step();
        expect(world.buildings).toHaveLength(0);
        expect(world.walkers).toHaveLength(1);
    });

    it('claims the tiles around the building', () => {
        const world = worldWithWalkers(plateau(12, 2, 2, 9, 9), [5, 5]);
        world.step();
        const castle = world.buildings[0];
        const r = claimRadius(castle.level);
        expect(world.claimAt(5 - r, 5 - r)).toBe(castle.id);
        expect(world.claimAt(5 + r, 5 + r)).toBe(castle.id);
        expect(world.claimAt(5 + r + 1, 5)).toBe(0);
    });

    it('does not settle inside another building\'s claim', () => {
        const world = worldWithWalkers(plateau(12, 2, 2, 9, 9), [5, 5]);
        world.step(); // castle claims tiles 3..7
        world.walkers.push(new Walker(99, 7, 5));
        world.step();
        expect(world.buildings).toHaveLength(1);
        expect(world.walkers).toHaveLength(1);
    });

    it('builds smaller when a neighbour is in the way', () => {
        // Flat tiles 2..10. A walker at (3,5) is too close to the edge of the flat
        // area for a castle, so it builds a manor claiming tiles 2..4.
        const world = worldWithWalkers(plateau(14, 2, 2, 11, 11), [3, 5]);
        world.step();
        expect(world.buildings[0].level).toBe(BuildingLevel.Manor);

        // At (6,5) the land allows a castle, but its 5×5 claim (4..8) would overlap
        // the manor, so it settles for a manor too (claim 5..7).
        world.walkers.push(new Walker(2, 6, 5));
        world.step();
        expect(world.buildings[1].level).toBe(BuildingLevel.Manor);
        expect(world.claimAt(4, 5)).toBe(world.buildings[0].id);
        expect(world.claimAt(5, 5)).toBe(world.buildings[1].id);
    });

    it('does not settle while walking between tiles', () => {
        const world = worldWithWalkers(plateau(10, 4, 4, 6, 5), [4, 4]);
        const walker = world.walkers[0];
        walker.x = 4.8; // part-way to the next tile
        walker.prevX = 4.8;
        walker.targetTx = 5;
        world.step();
        expect(world.buildings).toHaveLength(0);
    });
});

describe('settling on a real island', () => {
    it('settles some walkers and never overlaps claims', () => {
        const world = new World(generateIsland(32, 7), 7);
        world.spawnWalkers(30);
        for (let i = 0; i < 600; i++) world.step();
        expect(world.buildings.length).toBeGreaterThan(0);

        const seen = new Map<number, number>(); // tile index → building id
        for (const b of world.buildings) {
            const r = claimRadius(b.level);
            for (let y = b.ty - r; y <= b.ty + r; y++) {
                for (let x = b.tx - r; x <= b.tx + r; x++) {
                    if (x < 0 || y < 0 || x >= 32 || y >= 32) continue;
                    const key = y * 32 + x;
                    expect(seen.has(key), `tile ${x},${y}`).toBe(false);
                    seen.set(key, b.id);
                    expect(world.claimAt(x, y)).toBe(b.id);
                }
            }
        }
    });
});
