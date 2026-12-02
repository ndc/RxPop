import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland } from './heightmap';
import { BuildingLevel } from './flatness';
import { claimRadius } from './building';
import { DROWN_LOSS_TICKS, Walker } from './walker';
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

        // At (6,5) the land allows a castle, but a new building needs a one-tile
        // gap around its claim, so it is founded as a hut (gap 5..7). In the same
        // tick it upgrades as far as it can without overlapping the manor (upgrades
        // need no gap): a castle's claim 4..8 would overlap, so a manor (claim 5..7).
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

describe('terrain changes under buildings', () => {
    it('knocks a building down when its tile is no longer flat; people walk out', () => {
        const world = worldWithWalkers(plateau(10, 4, 4, 5, 5), [4, 4]);
        world.step();
        const hut = world.buildings[0];
        hut.population = 3;
        world.heightmap.raise(4, 4); // tile (4,4) is now sloped land
        world.step();
        expect(world.buildings).toHaveLength(0);
        expect(world.claimAt(4, 4)).toBe(0);
        expect(world.walkers).toHaveLength(1);
        expect(world.walkers[0].strength).toBe(3);
        expect([world.walkers[0].tileX, world.walkers[0].tileY]).toEqual([4, 4]);
    });

    it('turns everyone out to drown when the building\'s tile sinks into the sea', () => {
        const world = worldWithWalkers(plateau(10, 4, 4, 5, 5), [4, 4]);
        world.step();
        world.buildings[0].population = 3;
        world.heightmap.lower(4, 4); // the only land tile: nowhere to wade to
        world.step();
        expect(world.buildings).toHaveLength(0);
        expect(world.walkers.map((w) => w.strength)).toEqual([3]); // out in the water, not gone yet
        for (let i = 0; i < 3 * DROWN_LOSS_TICKS; i++) world.step();
        expect(world.walkers).toHaveLength(0);
        expect(world.population).toBe(0);
    });

    it('shrinks a castle to a manor when the outer ring is roughened; extra people walk out', () => {
        const world = worldWithWalkers(plateau(12, 2, 2, 9, 9), [5, 5]);
        world.step();
        const castle = world.buildings[0];
        expect(castle.level).toBe(BuildingLevel.Castle);
        castle.population = 30;

        world.heightmap.raise(3, 3); // tiles (2..3, 2..3) lose flatness; (3,3) is in the 5×5 only
        world.step();
        expect(castle.level).toBe(BuildingLevel.Manor);
        // 10 who no longer fit walk out; the manor is then full, so half the rest
        // leave too. Nobody is lost.
        expect(world.walkers.map((w) => w.strength)).toEqual([10, 10]);
        expect(castle.population).toBe(10);
        expect(world.population).toBe(30);
        expect(world.claimAt(3, 5)).toBe(0); // claim shrank from radius 2 to 1
        expect(world.claimAt(4, 5)).toBe(castle.id);
    });

    it('keeps buildings, claims and people consistent while the land is reshaped', () => {
        const world = new World(generateIsland(32, 5), 5);
        world.spawnWalkers(20);
        let rand = 12345;
        const next = () => (rand = (rand * 1103515245 + 12345) % 2147483648) / 2147483648;
        for (let tick = 0; tick < 2000; tick++) {
            if (tick % 2 === 0) {
                const x = Math.floor(next() * 33);
                const y = Math.floor(next() * 33);
                if (next() < 0.5) world.heightmap.raise(x, y);
                else world.heightmap.lower(x, y);
            }
            world.step();
        }

        // Every building sits on land that supports its level, within capacity.
        for (const b of world.buildings) {
            expect(b.level).toBeGreaterThan(BuildingLevel.None);
            expect(b.population).toBeLessThanOrEqual(b.capacity);
        }
        // Every claimed tile belongs to a live building whose claim covers it, and vice versa.
        for (let ty = 0; ty < 32; ty++) {
            for (let tx = 0; tx < 32; tx++) {
                const id = world.claimAt(tx, ty);
                if (id === 0) continue;
                const b = world.buildings.find((x) => x.id === id);
                expect(b, `claim ${id} at ${tx},${ty}`).toBeDefined();
                const r = claimRadius(b!.level);
                expect(Math.abs(tx - b!.tx) <= r && Math.abs(ty - b!.ty) <= r).toBe(true);
            }
        }
        for (const b of world.buildings) {
            const r = claimRadius(b.level);
            for (let y = Math.max(0, b.ty - r); y <= Math.min(31, b.ty + r); y++) {
                for (let x = Math.max(0, b.tx - r); x <= Math.min(31, b.tx + r); x++) {
                    expect(world.claimAt(x, y)).toBe(b.id);
                }
            }
        }
    });
});
