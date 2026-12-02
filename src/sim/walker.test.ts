import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland, mulberry32 } from './heightmap';
import { DROWN_LOSS_TICKS, Walker, isLandTile } from './walker';
import { World } from './world';

/** A flat square plateau of land at height 1, `inset` tiles in from each edge. */
function plateau(size: number, inset: number): Heightmap {
    const map = new Heightmap(size);
    for (let y = inset; y <= size - inset; y++) {
        for (let x = inset; x <= size - inset; x++) map.raise(x, y);
    }
    return map;
}

/**
 * Land where no tile is flat (so walkers wander instead of settling): a plateau
 * with every other corner raised one more step.
 */
function bumpy(size: number, inset: number): Heightmap {
    const map = plateau(size, inset);
    for (let y = inset + 1; y < size - inset; y++) {
        for (let x = inset + 1; x < size - inset; x++) if ((x + y) % 2 === 0) map.raise(x, y);
    }
    return map;
}

/** Lower a corner all the way to sea level. */
function sink(map: Heightmap, x: number, y: number): void {
    while (map.lower(x, y));
}

/** Sink tile (tx, ty) and every tile around it, so a walker there can't wade out. */
function drownTile(map: Heightmap, tx: number, ty: number): void {
    for (const [x, y] of [[tx, ty], [tx + 1, ty], [tx, ty + 1], [tx + 1, ty + 1]]) sink(map, x, y);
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

describe('walkers and changing terrain', () => {
    it('drowns a walker when its tile is lowered into the sea', () => {
        const world = new World(bumpy(10, 2), 1);
        world.walkers.push(new Walker(1, 4, 4));
        sink(world.heightmap, 4, 4); // one corner of tile (4,4) goes to sea level
        for (let i = 0; i < DROWN_LOSS_TICKS - 1; i++) world.step();
        expect(world.walkers).toHaveLength(1); // still struggling
        expect(world.walkers[0].isDrowning).toBe(true);
        world.step();
        expect(world.walkers).toHaveLength(0);
    });

    it('keeps other walkers alive when one drowns', () => {
        const world = new World(bumpy(12, 2), 1);
        world.walkers.push(new Walker(1, 3, 3), new Walker(2, 8, 8));
        sink(world.heightmap, 3, 3);
        for (let i = 0; i < DROWN_LOSS_TICKS; i++) world.step();
        expect(world.walkers.map((w) => w.id)).toEqual([2]);
    });

    it('loses one person every DROWN_LOSS_TICKS in the sea, so a stronger walker lasts longer', () => {
        const world = new World(bumpy(12, 2), 1);
        world.walkers.push(new Walker(1, 3, 3, 2), new Walker(2, 8, 8, 5));
        drownTile(world.heightmap, 3, 3);
        drownTile(world.heightmap, 8, 8);
        for (let i = 0; i < DROWN_LOSS_TICKS; i++) world.step();
        expect(world.walkers.map((w) => [w.id, w.strength])).toEqual([[1, 1], [2, 4]]);
        for (let i = 0; i < DROWN_LOSS_TICKS; i++) world.step();
        expect(world.walkers.map((w) => [w.id, w.strength])).toEqual([[2, 3]]);
        for (let i = 0; i < 3 * DROWN_LOSS_TICKS; i++) world.step();
        expect(world.walkers).toHaveLength(0);
    });

    it('saves the rest of a drowning walker when the land is raised in time', () => {
        const world = new World(bumpy(10, 2), 1);
        world.walkers.push(new Walker(1, 4, 4, 5));
        drownTile(world.heightmap, 4, 4);
        for (let i = 0; i < 2 * DROWN_LOSS_TICKS; i++) world.step();
        expect(world.walkers[0].strength).toBe(3);

        for (const [x, y] of [[4, 4], [5, 4], [4, 5], [5, 5]]) world.heightmap.raise(x, y);
        expect(isLandTile(world.heightmap, 4, 4)).toBe(true);
        // Saved: the raised tile is flat, so it may settle there at once.
        for (let i = 0; i < 5 * DROWN_LOSS_TICKS; i++) world.step();
        expect(world.population).toBe(3); // the lost stay lost
        expect(world.walkers.some((w) => w.isDrowning)).toBe(false);
    });

    it('wades out onto land next to it, losing people only while in the sea', () => {
        const world = new World(bumpy(10, 2), 1);
        world.walkers.push(new Walker(1, 4, 4, 5));
        sink(world.heightmap, 4, 4); // only tile (4,4)'s corner: some neighbours stay land
        for (let i = 0; i < 100; i++) world.step();
        expect(world.population).toBe(4);
        for (const w of world.walkers) expect(isLandTile(world.heightmap, w.tileX, w.tileY)).toBe(true);
    });

    it('reports a drown event for each person lost to the sea', () => {
        const world = new World(bumpy(10, 2), 1);
        world.walkers.push(new Walker(1, 4, 4, 2));
        drownTile(world.heightmap, 4, 4);
        let drowned = 0;
        for (let i = 0; i < 3 * DROWN_LOSS_TICKS; i++) {
            world.step();
            drowned += world.events.filter((e) => e.kind === 'drown').length;
        }
        expect(drowned).toBe(2);
    });

    it('keeps its drowning count through a save', () => {
        const world = new World(bumpy(10, 2), 1);
        world.walkers.push(new Walker(1, 4, 4, 5));
        sink(world.heightmap, 4, 4);
        for (let i = 0; i < 3; i++) world.step();
        const restored = World.fromSnapshot(JSON.parse(JSON.stringify(world.snapshot())));
        expect(restored.walkers[0].drowningTicks).toBe(3);
    });

    it('turns back when the tile ahead becomes water', () => {
        const world = new World(bumpy(10, 2), 1);
        const walker = new Walker(1, 4, 4);
        world.walkers.push(walker);
        walker.targetTx = 5; // heading east
        walker.targetTy = 4;
        world.step();
        expect(walker.x).toBeGreaterThan(4.5);

        // Sink the far side of tile (5,4); the walker's own tile (4,4) stays land.
        sink(world.heightmap, 6, 4);
        sink(world.heightmap, 6, 5);
        expect(isLandTile(world.heightmap, 5, 4)).toBe(false);
        expect(isLandTile(world.heightmap, 4, 4)).toBe(true);

        // Next tick it turns round, back to the centre of its own tile.
        const x = walker.x;
        world.step();
        expect(walker.x).toBeLessThan(x);
        expect(walker.tileX).toBe(4);

        // It keeps going without drowning (it may settle if the sinking left flat land).
        for (let i = 0; i < 200; i++) {
            world.step();
            for (const w of world.walkers) expect(isLandTile(world.heightmap, w.tileX, w.tileY)).toBe(true);
        }
        expect(world.walkers.length + world.buildings.length).toBe(1);
    });

    it('rides up with the land when it is raised', () => {
        const world = new World(bumpy(10, 2), 1);
        const walker = new Walker(1, 4, 4);
        world.walkers.push(walker);
        world.heightmap.raise(4, 4);
        world.step();
        expect(world.walkers).toHaveLength(1);
    });

    it('no walker on land is drowning while the terrain is reshaped', () => {
        const world = new World(generateIsland(32, 8), 8);
        world.spawnWalkers(30);
        const rand = mulberry32(80);
        const corners = world.heightmap.corners;
        for (let tick = 0; tick < 1500; tick++) {
            if (tick % 3 === 0) {
                const x = Math.floor(rand() * corners);
                const y = Math.floor(rand() * corners);
                if (rand() < 0.5) world.heightmap.raise(x, y);
                else sink(world.heightmap, x, y);
            }
            world.step();
            for (const w of world.walkers) {
                // Off land is allowed: it drowns or wades out (see DROWN_LOSS_TICKS).
                if (isLandTile(world.heightmap, w.tileX, w.tileY)) expect(w.isDrowning, `walker ${w.id} at tick ${tick}`).toBe(false);
            }
        }
    });
});
