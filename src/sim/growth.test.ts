import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland } from './heightmap';
import { BuildingLevel } from './flatness';
import { Building, capacity, growthInterval } from './building';
import { Walker } from './walker';
import { NEW_WALKER_SETTLE_DELAY, WALKER_FADE_TICKS, World } from './world';

/** Raise every corner in [x0..x1] × [y0..y1] once: flat tiles x0..x1-1 × y0..y1-1. */
function raiseRect(map: Heightmap, x0: number, y0: number, x1: number, y1: number): Heightmap {
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) map.raise(x, y);
    }
    return map;
}

/** A world with one hut on the lone flat tile (4,4). */
function hutWorld(): World {
    const world = new World(raiseRect(new Heightmap(10), 4, 4, 5, 5), 1);
    world.walkers.push(new Walker(1, 4, 4));
    world.step();
    return world;
}

describe('Building growth', () => {
    it('gains a person every growth interval', () => {
        const b = new Building(1, 0, 0, BuildingLevel.Hut);
        const interval = growthInterval(BuildingLevel.Hut);
        for (let i = 0; i < interval - 1; i++) b.grow();
        expect(b.population).toBe(1);
        b.grow();
        expect(b.population).toBe(2);
    });

    it('stops at capacity', () => {
        const b = new Building(1, 0, 0, BuildingLevel.Hut);
        for (let i = 0; i < 10_000; i++) b.grow();
        expect(b.population).toBe(capacity(BuildingLevel.Hut));
        expect(b.isFull).toBe(true);
    });

    it('bigger buildings hold more and grow faster', () => {
        const levels = [BuildingLevel.Hut, BuildingLevel.House, BuildingLevel.Manor, BuildingLevel.Castle];
        for (let i = 1; i < levels.length; i++) {
            expect(capacity(levels[i])).toBeGreaterThan(capacity(levels[i - 1]));
            expect(growthInterval(levels[i])).toBeLessThan(growthInterval(levels[i - 1]));
        }
    });
});

describe('releasing walkers', () => {
    it('sends half the people out as one walker when full', () => {
        const world = hutWorld();
        const hut = world.buildings[0];
        const cap = capacity(BuildingLevel.Hut);
        while (world.walkers.length === 0) world.step();
        expect(world.walkers).toHaveLength(1);
        expect(world.walkers[0].strength).toBe(Math.floor(cap / 2));
        expect(hut.population).toBe(cap - Math.floor(cap / 2));
    });

    it('keeps everyone when people move out', () => {
        const world = hutWorld();
        const hut = world.buildings[0];
        while (world.walkers.length === 0) world.step();
        // The hut was full: those people are now split between the hut and the walker.
        expect(hut.population + world.walkers[0].strength).toBe(capacity(BuildingLevel.Hut));
    });

    it('does not let a new walker settle straight away', () => {
        // A hut in a big flat area: every tile next to it is free flat land.
        const map = raiseRect(new Heightmap(16), 2, 2, 13, 13);
        const world = new World(map, 1);
        const hut = new Building(1, 7, 7, BuildingLevel.Hut, capacity(BuildingLevel.Hut) - 1);
        world.buildings.push(hut);
        // Grow until it releases a walker.
        while (world.walkers.length === 0) world.step();
        const walker = world.walkers[0];
        for (let i = 0; i < NEW_WALKER_SETTLE_DELAY - 1; i++) {
            world.step();
            expect(world.walkers).toContain(walker);
        }
    });

    it('the walker\'s people move into the building it founds', () => {
        const world = new World(raiseRect(new Heightmap(10), 4, 4, 5, 5), 1);
        world.walkers.push(new Walker(1, 4, 4, 3));
        world.step();
        expect(world.buildings[0].population).toBe(3);
    });
});

describe('upgrading', () => {
    /** Raise every sea-level corner in the rectangle to height 1. */
    function fillToOne(map: Heightmap, x0: number, y0: number, x1: number, y1: number): void {
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) if (map.get(x, y) === 0) map.raise(x, y);
        }
    }

    it('a hut becomes a manor when the land around it is flattened', () => {
        const world = hutWorld();
        expect(world.buildings[0].level).toBe(BuildingLevel.Hut);
        fillToOne(world.heightmap, 3, 3, 6, 6); // tiles 3..5 now flat at height 1
        world.step();
        expect(world.buildings[0].level).toBe(BuildingLevel.Manor);
    });

    it('does not upgrade into a neighbour\'s claim', () => {
        // Flat tiles (4..6, 4): huts at (4,4) and (6,4), the one-tile gap new
        // buildings need between them.
        const world = new World(raiseRect(new Heightmap(12), 4, 4, 7, 5), 1);
        world.walkers.push(new Walker(1, 4, 4), new Walker(2, 6, 4));
        world.step();
        expect(world.buildings.map((b) => b.level)).toEqual([BuildingLevel.Hut, BuildingLevel.Hut]);

        // Flatten the whole 5×5 around (4,4): the land allows a castle, but its
        // claim (2..6) would cover the neighbour's tile (6,4), so it stops at a manor.
        fillToOne(world.heightmap, 2, 2, 8, 7);
        world.step();
        expect(world.buildings[0].level).toBe(BuildingLevel.Manor);
        expect(world.claimAt(6, 4)).toBe(world.buildings[1].id);
    });

    it('a new building keeps a one-tile gap from other buildings', () => {
        const world = new World(raiseRect(new Heightmap(12), 2, 2, 10, 10), 1);
        world.walkers.push(new Walker(1, 5, 5));
        world.step(); // a castle, claiming 3..7
        world.walkers.push(new Walker(2, 8, 5), new Walker(3, 9, 5));
        world.step();
        // (8,5) is right next to the castle's claim: no room. (9,5) leaves a gap.
        expect(world.buildings.map((b) => [b.tx, b.ty])).toEqual([[5, 5], [9, 5]]);
    });
});

describe('a growing island', () => {
    it('population grows and stays consistent over time', () => {
        const world = new World(generateIsland(32, 7), 7);
        world.spawnWalkers(10);
        const start = world.population;
        for (let i = 0; i < 3000; i++) world.step();
        expect(world.population).toBeGreaterThan(start);
        for (const b of world.buildings) {
            expect(b.population).toBeGreaterThan(0);
            expect(b.population).toBeLessThanOrEqual(b.capacity);
        }
    });
});

describe('walkers without a home', () => {
    /** Bumpy land: every tile is land but none is flat, so walkers can never settle. */
    function bumpyWorld(): World {
        const map = raiseRect(new Heightmap(12), 1, 1, 11, 11);
        for (let y = 2; y < 11; y++) for (let x = 2; x < 11; x++) if ((x + y) % 2 === 0) map.raise(x, y);
        return new World(map, 1);
    }

    it('lose one person every WALKER_FADE_TICKS', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 5, 5, 3));
        for (let i = 0; i < WALKER_FADE_TICKS - 1; i++) world.step();
        expect(world.walkers[0].strength).toBe(3);
        world.step();
        expect(world.walkers[0].strength).toBe(2);
    });

    it('count down ticksToNextLoss to the moment they lose someone', () => {
        const world = bumpyWorld();
        const walker = new Walker(1, 5, 5, 2);
        world.walkers.push(walker);
        expect(walker.ticksToNextLoss).toBe(WALKER_FADE_TICKS);
        for (let i = 0; i < WALKER_FADE_TICKS - 1; i++) world.step();
        expect(walker.ticksToNextLoss).toBe(1);
        expect(walker.strength).toBe(2);
        world.step();
        expect(walker.strength).toBe(1);
        expect(walker.ticksToNextLoss).toBe(WALKER_FADE_TICKS);
    });

    it('are gone once nobody is left', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 5, 5, 2));
        for (let i = 0; i < WALKER_FADE_TICKS * 2; i++) world.step();
        expect(world.walkers).toHaveLength(0);
    });

    it('keep the population bounded on a crowded island', () => {
        const world = new World(generateIsland(32, 7), 7);
        world.spawnWalkers(10);
        const counts: number[] = [];
        for (let i = 1; i <= 6000; i++) {
            world.step();
            if (i % 1500 === 0) counts.push(world.population);
        }
        // Without terraforming the island fills up and the population levels off.
        const [, , third, fourth] = counts;
        expect(fourth).toBeLessThan(third * 1.5);
    });
});
