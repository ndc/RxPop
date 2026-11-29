import { describe, expect, it } from 'vitest';
import { Heightmap } from './heightmap';
import { BuildingLevel } from './flatness';
import { Building } from './building';
import { Walker } from './walker';
import { World } from './world';
import { MANA_PER_PERSON_PER_TICK, MAX_MANA, STARTING_MANA, terraformCost } from './mana';

/** A flat plateau of tiles 2..size-3 at height 1, so buildings placed on it survive. */
function flatWorld(size = 12): World {
    const map = new Heightmap(size);
    for (let y = 2; y <= size - 2; y++) {
        for (let x = 2; x <= size - 2; x++) map.raise(x, y);
    }
    return new World(map, 1);
}

describe('terraformCost', () => {
    it('prices an edit without changing the map', () => {
        const map = new Heightmap(8);
        map.raise(4, 4);
        expect(terraformCost(map, 4, 4, 'raise')).toBe(9);
        expect(map.get(4, 4)).toBe(1);
        expect(terraformCost(map, 4, 4, 'lower')).toBe(1);
        expect(terraformCost(map, 0, 0, 'lower')).toBe(0); // already at sea level
    });
});

describe('mana income', () => {
    it('starts at the starting amount', () => {
        expect(flatWorld().mana).toBe(STARTING_MANA);
    });

    it('grows each tick with the people living in buildings', () => {
        const world = flatWorld();
        world.buildings.push(new Building(1, 5, 5, BuildingLevel.Hut, 3));
        world.step();
        // Income is added at the end of the tick, from the people living there then.
        expect(world.settledPopulation).toBe(3);
        expect(world.mana).toBeCloseTo(STARTING_MANA + 3 * MANA_PER_PERSON_PER_TICK);
    });

    it('ignores people out walking', () => {
        const world = flatWorld();
        const walker = new Walker(1, 5, 5, 50);
        walker.settleDelay = 1000; // keep walking rather than settling
        world.walkers.push(walker);
        world.step();
        expect(world.population).toBe(50);
        expect(world.mana).toBe(STARTING_MANA);
    });

    it('never goes above the cap', () => {
        const world = flatWorld();
        world.buildings.push(new Building(1, 5, 5, BuildingLevel.Hut, 4));
        world.mana = MAX_MANA - 0.001;
        for (let i = 0; i < 10; i++) world.step();
        expect(world.mana).toBe(MAX_MANA);
    });
});

describe('World.terraform', () => {
    it('charges the number of corners changed', () => {
        const world = new World(new Heightmap(8), 1);
        world.heightmap.raise(4, 4);
        const before = world.mana;
        expect(world.terraform(4, 4, 'raise')).toEqual({ ok: true, cost: 9 });
        expect(world.heightmap.get(4, 4)).toBe(2);
        expect(world.mana).toBe(before - 9);
    });

    it('refuses an edit it cannot afford, leaving land and mana alone', () => {
        const world = new World(new Heightmap(8), 1);
        world.heightmap.raise(4, 4);
        world.mana = 5;
        expect(world.terraform(4, 4, 'raise')).toEqual({ ok: false, cost: 9 });
        expect(world.heightmap.get(4, 4)).toBe(1);
        expect(world.mana).toBe(5);
    });

    it('allows an edit that costs exactly what is left', () => {
        const world = new World(new Heightmap(8), 1);
        world.mana = 1;
        expect(world.terraform(4, 4, 'raise').ok).toBe(true);
        expect(world.mana).toBe(0);
    });

    it('an edit that changes nothing is free', () => {
        const world = new World(new Heightmap(8), 1);
        world.mana = 0;
        expect(world.terraform(4, 4, 'lower')).toEqual({ ok: true, cost: 0 });
    });

    it('refuses corners off the map', () => {
        const world = new World(new Heightmap(8), 1);
        expect(world.terraform(-1, 3, 'raise')).toEqual({ ok: false, cost: 0 });
        expect(world.terraform(9, 3, 'raise').ok).toBe(false);
    });
});
