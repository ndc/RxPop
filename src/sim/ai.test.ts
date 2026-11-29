import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland } from './heightmap';
import { BuildingLevel } from './flatness';
import { Walker } from './walker';
import { World } from './world';
import { MAX_MANA } from './mana';
import { AiGod, PERSONAS, type Persona, getPersona } from './ai';
import { type Controller, PLAYER, RIVAL } from './tribe';

const HUMAN_AND_BUILDER: Controller[] = [{ kind: 'human' }, { kind: 'ai', persona: 'builder' }];

/** A rival hut on the lone flat tile (7,7) of an otherwise sea-level map, with plenty of mana. */
function rivalHutWorld(controllers = HUMAN_AND_BUILDER): World {
    const map = new Heightmap(16);
    for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8]]) map.raise(x, y);
    const world = new World(map, 3, controllers);
    world.walkers.push(new Walker(1, 7, 7, 1, RIVAL));
    world.step();
    expect(world.buildings[0]?.level).toBe(BuildingLevel.Hut);
    world.tribes[RIVAL].mana = MAX_MANA;
    return world;
}

describe('personas', () => {
    it('a world creates an AI god for each AI tribe', () => {
        const world = new World(new Heightmap(8), 1, HUMAN_AND_BUILDER);
        expect(world.ais).toHaveLength(1);
        expect(world.ais[0].tribe).toBe(RIVAL);
        expect(world.ais[0].persona).toBe(PERSONAS.builder);
    });

    it('rejects an unknown persona', () => {
        expect(() => getPersona('nobody')).toThrow(RangeError);
        expect(() => new World(new Heightmap(8), 1, [{ kind: 'human' }, { kind: 'ai', persona: 'nobody' }]))
            .toThrow(RangeError);
    });
});

describe('AiGod', () => {
    it('levels the land around its building so it grows', () => {
        const world = rivalHutWorld();
        for (let i = 0; i < 600; i++) {
            world.step();
            // Isolate the AI: drop the hut's released walkers so they can't settle
            // in the space it is levelling and block the upgrade.
            world.walkers.length = 0;
        }
        const hut = world.buildings.find((b) => b.tx === 7 && b.ty === 7);
        expect(hut).toBeDefined();
        expect(hut!.level).toBeGreaterThan(BuildingLevel.Hut);
    });

    it('pays with its own mana, never the player\'s', () => {
        const world = rivalHutWorld();
        world.tribes[PLAYER].mana = 0; // no player buildings, so no player income either
        for (let i = 0; i < 300; i++) world.step();
        expect(world.tribes[PLAYER].mana).toBe(0);
        expect(world.tribes[RIVAL].mana).toBeLessThan(MAX_MANA);
    });

    it('keeps its mana reserve and never goes negative', () => {
        const world = new World(generateIsland(48, 7), 7, HUMAN_AND_BUILDER);
        world.spawnWalkers(10, RIVAL);
        const reserve = PERSONAS.builder.manaReserve;
        for (let i = 0; i < 2000; i++) {
            const before = world.tribes[RIVAL].mana;
            world.step();
            const after = world.tribes[RIVAL].mana;
            // Mana may only drop when it was above the reserve, and never below it by spending.
            if (after < before) expect(after).toBeGreaterThanOrEqual(reserve - 1e-9);
            expect(after).toBeGreaterThanOrEqual(0);
        }
    });

    it('never damages a building', () => {
        const world = new World(generateIsland(48, 9), 9, HUMAN_AND_BUILDER);
        world.spawnWalkers(15, RIVAL);
        world.spawnWalkers(15, PLAYER);
        for (let i = 0; i < 300; i++) world.step(); // let both tribes settle
        world.tribes[RIVAL].mana = MAX_MANA;
        const levels = new Map(world.buildings.map((b) => [b.id, b.level]));
        // Only the AI touches the land from here; no building may shrink or disappear because of it.
        for (let i = 0; i < 500; i++) {
            world.step();
            for (const b of world.buildings) {
                const was = levels.get(b.id);
                if (was !== undefined) expect(b.level).toBeGreaterThanOrEqual(was);
                levels.set(b.id, b.level);
            }
        }
        for (const id of levels.keys()) {
            // Buildings never vanish (they don't drown or get knocked down by the AI).
            expect(world.buildings.some((b) => b.id === id)).toBe(true);
        }
    });

    it('different personas play differently', () => {
        // A miser keeps so much in reserve that it never acts.
        const miser: Persona = { ...PERSONAS.builder, manaReserve: MAX_MANA + 1 };
        const builderWorld = rivalHutWorld();
        const miserWorld = rivalHutWorld();
        (miserWorld.ais as AiGod[])[0] = new AiGod(RIVAL, miser);
        const before = miserWorld.heightmap.clone();
        for (let i = 0; i < 200; i++) {
            builderWorld.step();
            miserWorld.step();
        }
        let changed = 0;
        for (let y = 0; y <= 16; y++) {
            for (let x = 0; x <= 16; x++) if (miserWorld.heightmap.get(x, y) !== before.get(x, y)) changed++;
        }
        expect(changed).toBe(0);
        expect(builderWorld.tribes[RIVAL].mana).toBeLessThan(miserWorld.tribes[RIVAL].mana);
    });

    it('acts only every thinkInterval ticks', () => {
        const world = rivalHutWorld();
        const interval = PERSONAS.builder.thinkInterval;
        let actions = 0;
        let last = world.tribes[RIVAL].mana;
        for (let i = 0; i < interval * 20; i++) {
            world.step();
            const now = world.tribes[RIVAL].mana;
            if (now < last) actions++;
            last = now;
        }
        expect(actions).toBeGreaterThan(0);
        expect(actions).toBeLessThanOrEqual(20);
    });
});
