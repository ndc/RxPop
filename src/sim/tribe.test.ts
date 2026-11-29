import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland } from './heightmap';
import { BuildingLevel } from './flatness';
import { Building, capacity } from './building';
import { Walker } from './walker';
import { World } from './world';
import { MANA_PER_PERSON_PER_TICK, STARTING_MANA } from './mana';
import { type Controller, PLAYER, RIVAL } from './tribe';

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

    it('one tribe\'s claim blocks the other tribe from building there', () => {
        const world = flatWorld();
        world.walkers.push(new Walker(1, 6, 6, 1, PLAYER));
        world.step();
        const claimed = world.buildings[0];
        world.walkers.push(new Walker(2, claimed.tx, claimed.ty, 1, RIVAL));
        world.walkers[0].settleDelay = 0;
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
