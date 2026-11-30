import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland } from './heightmap';
import { BuildingLevel } from './flatness';
import { Building, capacity } from './building';
import { World } from './world';
import { MANA_PER_PERSON_PER_TICK, STARTING_MANA } from './mana';
import { type Controller, PLAYER, RIVAL } from './tribe';
import { findStartPositions } from './startPositions';
import { MAP_KINDS, generateMap, landComponents } from './mapgen';
import { Walker, isLandTile } from './walker';

const TWO_TRIBES: Controller[] = [{ kind: 'human' }, { kind: 'ai', persona: 'builder' }];

/** Flat tiles 2..size-3 at height 1. */
function flatWorld(size = 14): World {
    const map = new Heightmap(size);
    for (let y = 2; y <= size - 2; y++) {
        for (let x = 2; x <= size - 2; x++) map.raise(x, y);
    }
    return new World(map, 1, TWO_TRIBES);
}

describe('tribes', () => {
    it('a world has one human tribe by default', () => {
        const world = new World(new Heightmap(4), 1);
        expect(world.tribes).toHaveLength(1);
        expect(world.tribes[PLAYER].controller).toEqual({ kind: 'human' });
    });

    it('each tribe starts with its own mana', () => {
        const world = flatWorld();
        expect(world.tribes.map((t) => t.mana)).toEqual([STARTING_MANA, STARTING_MANA]);
        expect(world.tribes[RIVAL].controller).toEqual({ kind: 'ai', persona: 'builder' });
    });

    it('a settling walker founds a building of its own tribe', () => {
        const world = flatWorld();
        world.walkers.push(new Walker(1, 4, 4, 2, RIVAL));
        world.step();
        expect(world.buildings[0].tribe).toBe(RIVAL);
    });

    it('a building releases walkers of its own tribe', () => {
        const world = flatWorld();
        // A full castle (the level this flat land allows, so it doesn't change).
        world.buildings.push(new Building(1, 6, 6, BuildingLevel.Castle, capacity(BuildingLevel.Castle), RIVAL));
        world.step();
        expect(world.walkers.length).toBeGreaterThan(0);
        for (const w of world.walkers) expect(w.tribe).toBe(RIVAL);
    });

    it('counts population per tribe', () => {
        const world = flatWorld();
        world.buildings.push(new Building(1, 4, 4, BuildingLevel.Hut, 3, PLAYER));
        world.buildings.push(new Building(2, 9, 9, BuildingLevel.Hut, 2, RIVAL));
        const walker = new Walker(3, 6, 6, 5, RIVAL);
        world.walkers.push(walker);
        expect(world.populationOf(PLAYER)).toBe(3);
        expect(world.populationOf(RIVAL)).toBe(7);
        expect(world.settledPopulationOf(RIVAL)).toBe(2);
        expect(world.population).toBe(10);
    });

    it('each tribe earns mana from its own settled people', () => {
        const world = flatWorld();
        world.buildings.push(new Building(1, 4, 4, BuildingLevel.Hut, 1, PLAYER));
        world.buildings.push(new Building(2, 9, 9, BuildingLevel.Hut, 3, RIVAL));
        world.step();
        expect(world.tribes[PLAYER].mana).toBeCloseTo(STARTING_MANA + 1 * MANA_PER_PERSON_PER_TICK);
        expect(world.tribes[RIVAL].mana).toBeCloseTo(STARTING_MANA + 3 * MANA_PER_PERSON_PER_TICK);
    });

    it('terraform charges the tribe that acts', () => {
        const world = new World(new Heightmap(8), 1, TWO_TRIBES);
        expect(world.terraform(4, 4, 'raise', RIVAL)).toEqual({ ok: true, cost: 1 });
        expect(world.tribes[RIVAL].mana).toBe(STARTING_MANA - 1);
        expect(world.tribes[PLAYER].mana).toBe(STARTING_MANA);
        world.tribes[RIVAL].mana = 0;
        expect(world.terraform(4, 4, 'raise', RIVAL).ok).toBe(false);
        expect(world.terraform(4, 4, 'raise').ok).toBe(true); // the player can still pay
    });

    it('rejects a tribe that does not exist', () => {
        const world = new World(new Heightmap(8), 1);
        expect(() => world.terraform(4, 4, 'raise', 3)).toThrow(RangeError);
    });

    it('one tribe\'s claim blocks the other tribe from building next to it', () => {
        const world = flatWorld();
        world.walkers.push(new Walker(1, 6, 6, 1, PLAYER));
        world.step(); // a castle claiming 4..8
        // (9,6) is just outside the claim but inside the gap a new building needs.
        // (A walker inside the claim would attack the building instead.)
        world.walkers.push(new Walker(2, 9, 6, 1, RIVAL));
        world.step();
        expect(world.buildings).toHaveLength(1);
        expect(world.buildings[0].tribe).toBe(PLAYER);
    });

    it('spawns walkers for the requested tribe', () => {
        const world = new World(generateIsland(32, 7), 7, TWO_TRIBES);
        world.spawnWalkers(5, RIVAL);
        expect(world.walkers).toHaveLength(5);
        for (const w of world.walkers) expect(w.tribe).toBe(RIVAL);
    });
});

describe('starting positions', () => {
    it('finds two land tiles far apart on the island', () => {
        const map = generateIsland(48, 7);
        const starts = findStartPositions(map)!;
        expect(starts).not.toBeNull();
        const [a, b] = starts;
        expect(isLandTile(map, a.tx, a.ty)).toBe(true);
        expect(isLandTile(map, b.tx, b.ty)).toBe(true);
        expect(Math.hypot(a.tx - b.tx, a.ty - b.ty)).toBeGreaterThan(map.size * 0.35);
    });

    it('starts both tribes on the same piece of land, not on a stray islet', () => {
        // A big island on the left and a small one far to the right. Farthest-apart
        // land would put one tribe on the islet; both must start on the big island.
        const map = new Heightmap(40);
        for (let y = 5; y <= 30; y++) for (let x = 5; x <= 20; x++) if (map.get(x, y) === 0) map.raise(x, y);
        for (let y = 30; y <= 33; y++) for (let x = 33; x <= 36; x++) if (map.get(x, y) === 0) map.raise(x, y);
        const [a, b] = findStartPositions(map)!;
        expect(a.tx).toBeLessThan(21);
        expect(b.tx).toBeLessThan(21);
    });

    it('starts the tribes within walking reach of each other on every map shape', () => {
        for (const kind of MAP_KINDS) {
            for (const seed of [1, 2, 3, 4, 5]) {
                const map = generateMap(kind, 48, seed);
                const [a, b] = findStartPositions(map)!;
                const [main] = landComponents(map);
                expect(main).toContain(a.ty * 48 + a.tx);
                expect(main).toContain(b.ty * 48 + b.tx);
                expect(Math.hypot(a.tx - b.tx, a.ty - b.ty)).toBeGreaterThan(48 * 0.3);
            }
        }
    });

    it('returns null when there is not enough land', () => {
        expect(findStartPositions(new Heightmap(8))).toBeNull();
    });

    it('spawns a tribe\'s walkers on land near its starting point', () => {
        const map = generateIsland(48, 7);
        const world = new World(map, 7, TWO_TRIBES);
        const [, rivalStart] = findStartPositions(map)!;
        expect(world.spawnWalkersNear(10, RIVAL, rivalStart.tx, rivalStart.ty)).toBe(10);
        for (const w of world.walkers) {
            expect(w.tribe).toBe(RIVAL);
            expect(isLandTile(map, w.tileX, w.tileY)).toBe(true);
            expect(Math.abs(w.tileX - rivalStart.tx)).toBeLessThanOrEqual(12);
            expect(Math.abs(w.tileY - rivalStart.ty)).toBeLessThanOrEqual(12);
        }
    });

    it('widens the search when the land near the point is small', () => {
        // A tiny 2×2 islet far from a bigger landmass: asking for 10 walkers there
        // still places them all, some on the bigger land.
        const map = new Heightmap(30);
        for (let y = 2; y <= 4; y++) for (let x = 2; x <= 4; x++) map.raise(x, y);
        for (let y = 10; y <= 25; y++) for (let x = 10; x <= 25; x++) map.raise(x, y);
        const world = new World(map, 1, TWO_TRIBES);
        expect(world.spawnWalkersNear(10, PLAYER, 3, 3, 2)).toBe(10);
    });
});

describe('outcome', () => {
    it('is still playing while two tribes have people', () => {
        const world = flatWorld();
        world.buildings.push(new Building(1, 4, 4, BuildingLevel.Hut, 1, PLAYER));
        world.walkers.push(new Walker(2, 9, 9, 1, RIVAL));
        expect(world.outcome()).toEqual({ over: false });
    });

    it('the last tribe with people wins', () => {
        const world = flatWorld();
        world.walkers.push(new Walker(1, 9, 9, 3, RIVAL));
        expect(world.outcome()).toEqual({ over: true, winner: RIVAL });
    });

    it('is a draw when every tribe is gone', () => {
        expect(flatWorld().outcome()).toEqual({ over: true, winner: null });
    });

    it('a single-tribe world has no opponent and never ends', () => {
        expect(new World(new Heightmap(8), 1).outcome()).toEqual({ over: false });
    });

    it('ends when the last enemy walker is beaten', () => {
        const world = flatWorld();
        world.walkers.push(new Walker(1, 6, 6, 2, PLAYER));
        world.step(); // the player settles (and claims land)
        world.walkers.push(new Walker(2, 6, 6, 1, RIVAL)); // walks into the claim and loses
        world.step();
        expect(world.outcome()).toEqual({ over: true, winner: PLAYER });
    });
});
