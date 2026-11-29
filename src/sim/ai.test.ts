import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import { Heightmap, generateIsland } from './heightmap';
import { BuildingLevel } from './flatness';
import { Walker } from './walker';
import { World } from './world';
import { MAX_MANA } from './mana';
import { type Controller, PLAYER, RIVAL } from './tribe';
import { startScripts } from '../script/host';
import builderSource from '../scripts/builder.js?raw';

const HUMAN_AND_BUILDER: Controller[] = [{ kind: 'human' }, { kind: 'ai', persona: 'builder' }];

/** A persona constant from the builder script, so the tests follow the script. */
function builderConstant(name: string): number {
    const match = builderSource.match(new RegExp(`const ${name} = (\\d+(?:\\.\\d+)?)`));
    if (!match) throw new Error(`builder.js has no ${name}`);
    return Number(match[1]);
}
const THINK_EVERY = builderConstant('THINK_EVERY');
const MANA_RESERVE = builderConstant('MANA_RESERVE');

/** Start the AI scripts of a world (the game does this in main.ts). */
function withScripts(world: World): World {
    startScripts(world, rx);
    return world;
}

/** A rival hut on the lone flat tile (7,7) of an otherwise sea-level map, with plenty of mana. */
function rivalHutWorld(controllers = HUMAN_AND_BUILDER): World {
    const map = new Heightmap(16);
    for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8]]) map.raise(x, y);
    const world = withScripts(new World(map, 3, controllers));
    world.walkers.push(new Walker(1, 7, 7, 1, RIVAL));
    world.step();
    expect(world.buildings[0]?.level).toBe(BuildingLevel.Hut);
    world.tribes[RIVAL].mana = MAX_MANA;
    return world;
}

describe('AI tribes run their persona script', () => {
    it('an AI tribe is played by the script of its persona', () => {
        const world = new World(new Heightmap(8), 1, HUMAN_AND_BUILDER);
        const hosts = startScripts(world, rx);
        expect(hosts.map((h) => [h.tribe, h.state])).toEqual([[RIVAL, 'running']]);
    });

    it('rejects an unknown persona', () => {
        const world = new World(new Heightmap(8), 1, [{ kind: 'human' }, { kind: 'ai', persona: 'nobody' }]);
        expect(() => startScripts(world, rx)).toThrow(RangeError);
    });
});

describe('the builder script', () => {
    it('levels the land around its building so it grows', () => {
        const world = rivalHutWorld();
        for (let i = 0; i < 600; i++) world.step();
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
        const world = withScripts(new World(generateIsland(48, 7), 7, HUMAN_AND_BUILDER));
        world.spawnWalkers(10, RIVAL);
        for (let i = 0; i < 2000; i++) {
            const before = world.tribes[RIVAL].mana;
            world.step();
            const after = world.tribes[RIVAL].mana;
            // Mana may only drop by spending, and spending never goes below the reserve.
            if (after < before) expect(after).toBeGreaterThanOrEqual(MANA_RESERVE - 1e-9);
            expect(after).toBeGreaterThanOrEqual(0);
        }
    });

    it('never damages a building', () => {
        const world = withScripts(new World(generateIsland(48, 9), 9, HUMAN_AND_BUILDER));
        world.spawnWalkers(15, RIVAL);
        world.spawnWalkers(15, PLAYER);
        for (let i = 0; i < 300; i++) world.step(); // let both tribes settle
        world.tribes[RIVAL].mana = MAX_MANA;
        const levels = new Map(world.buildings.map((b) => [b.id, b.level]));
        // Only the AI touches the land from here; no building may shrink or disappear because of it.
        // Walkers are removed each tick so raids can't change buildings either.
        world.walkers.length = 0;
        for (let i = 0; i < 500; i++) {
            world.step();
            world.walkers.length = 0;
            for (const b of world.buildings) {
                const was = levels.get(b.id);
                if (was !== undefined) expect(b.level).toBeGreaterThanOrEqual(was);
                levels.set(b.id, b.level);
            }
        }
        for (const id of levels.keys()) expect(world.buildings.some((b) => b.id === id)).toBe(true);
    });

    it('different personas play differently', () => {
        // A miser: the same script with a reserve so big it never spends.
        const miserSource = builderSource.replace(/const MANA_RESERVE = \d+/, 'const MANA_RESERVE = 100000');
        const builderWorld = rivalHutWorld();
        const miserWorld = rivalHutWorld([{ kind: 'human' }, { kind: 'script', source: miserSource }]);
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

    it(`acts at most once every ${THINK_EVERY} ticks`, () => {
        const world = rivalHutWorld();
        let actions = 0;
        let last = world.tribes[RIVAL].mana;
        for (let i = 0; i < THINK_EVERY * 20; i++) {
            world.step();
            const now = world.tribes[RIVAL].mana;
            if (now < last) actions++;
            last = now;
        }
        expect(actions).toBeGreaterThan(0);
        expect(actions).toBeLessThanOrEqual(20);
    });
});

describe('levelling helpers through GodApi', () => {
    it('only offers edits for the god\'s own buildings', () => {
        const world = rivalHutWorld();
        const [hut] = world.god(RIVAL).myBuildings();
        expect(world.god(RIVAL).levellingCandidates(hut).length).toBeGreaterThan(0);
        expect(world.god(PLAYER).levellingCandidates(hut)).toEqual([]);
    });

    it('respects the cost limit and reports room to grow', () => {
        const world = rivalHutWorld();
        const [hut] = world.god(RIVAL).myBuildings();
        const edits = world.god(RIVAL).levellingCandidates(hut, 1);
        for (const e of edits) {
            expect(e.cost).toBeLessThanOrEqual(1);
            expect(e.room).toBe(BuildingLevel.Castle - BuildingLevel.Hut);
        }
    });
});

describe('the builder script uses powers', () => {
    /** The builder with some persona constants changed. */
    function persona(overrides: Record<string, number>): string {
        let source = builderSource;
        for (const [name, value] of Object.entries(overrides)) {
            const pattern = new RegExp(`const ${name} = [0-9.]+`);
            if (!pattern.test(source)) throw new Error(`builder.js has no ${name}`);
            source = source.replace(pattern, `const ${name} = ${value}`);
        }
        return source;
    }

    /**
     * Player castle on a flat area at (6,6), rival huts on flat land at (17,17):
     * close enough to matter, far enough apart not to touch.
     */
    function frontWorld(rivalSource: string): World {
        const map = new Heightmap(24);
        for (let y = 3; y <= 10; y++) for (let x = 3; x <= 10; x++) map.raise(x, y);
        for (let y = 15; y <= 20; y++) for (let x = 15; x <= 20; x++) map.raise(x, y);
        const world = withScripts(new World(map, 4, [{ kind: 'human' }, { kind: 'script', source: rivalSource }]));
        world.walkers.push(new Walker(1, 6, 6, 5, PLAYER), new Walker(2, 17, 17, 3, RIVAL));
        world.step();
        expect(world.buildings.map((b) => b.tribe).sort()).toEqual([PLAYER, RIVAL]);
        return world;
    }

    /** Powers cast by the rival during `ticks` ticks. */
    function rivalCasts(world: World, ticks: number): string[] {
        const casts: string[] = [];
        world.god(PLAYER).on('power', (e) => { if (e.tribe === RIVAL) casts.push(e.power); });
        for (let i = 0; i < ticks; i++) {
            world.tribes[RIVAL].mana = MAX_MANA;
            world.step();
            world.walkers.length = 0; // keep it about the gods: no raids
        }
        return casts;
    }

    it('a persona with POWER_USE 0 never casts', () => {
        const world = frontWorld(persona({ POWER_USE: 0, AGGRESSION: 1 }));
        expect(rivalCasts(world, 1000)).toEqual([]);
    });

    it('an aggressive persona strikes the enemy\'s best building with an earthquake', () => {
        const world = frontWorld(persona({ POWER_USE: 1, AGGRESSION: 1 }));
        const castle = world.buildings.find((b) => b.tribe === PLAYER)!;
        const casts = rivalCasts(world, 200);
        expect(casts).toContain('earthquake');
        expect(world.god(RIVAL).logs.some((l) => l.includes(`earthquake on the enemy at (${castle.tx}, ${castle.ty})`))).toBe(true);
    });

    it('rallies to its own building when it is attacked', () => {
        const world = frontWorld(builderSource);
        world.tribes[RIVAL].mana = MAX_MANA;
        const hut = world.buildings.find((b) => b.tribe === RIVAL)!;
        world.walkers.push(new Walker(9, hut.tx, hut.ty, 1, PLAYER)); // a weak raid
        world.step();
        expect(world.tribes[RIVAL].beacon).toEqual({ tx: hut.tx, ty: hut.ty });
    });

    it('never casts below its mana reserve', () => {
        const world = frontWorld(persona({ POWER_USE: 1, AGGRESSION: 1 }));
        const casts: number[] = [];
        world.god(PLAYER).on('power', (e) => { if (e.tribe === RIVAL) casts.push(world.tribes[RIVAL].mana); });
        for (let i = 0; i < 600; i++) {
            world.step();
            world.walkers.length = 0;
        }
        for (const manaAfter of casts) expect(manaAfter).toBeGreaterThanOrEqual(MANA_RESERVE - 1e-9);
    });
});
