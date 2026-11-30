import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import { Heightmap, generateIsland } from '../sim/heightmap';
import { BuildingLevel } from '../sim/flatness';
import { Building } from '../sim/building';
import { Walker } from '../sim/walker';
import { World } from '../sim/world';
import { MAX_MANA } from '../sim/mana';
import { type Controller, PLAYER, RIVAL } from '../sim/tribe';
import { startScripts } from '../script/host';
import { PERSONAS, PERSONA_SCRIPTS } from '.';

/** A number constant the persona's script declares at its top, so the tests follow the script. */
function constant(persona: string, name: string): number {
    const match = PERSONA_SCRIPTS[persona].match(new RegExp(`const ${name} = (\\d+(?:\\.\\d+)?)`));
    if (!match) throw new Error(`${persona}.js has no ${name}`);
    return Number(match[1]);
}

function rivalIs(persona: string): Controller[] {
    return [{ kind: 'human' }, { kind: 'ai', persona }];
}

/** A rival hut on the lone flat tile (7,7) of an otherwise sea-level map, with plenty of mana. */
function rivalHutWorld(persona: string): World {
    const map = new Heightmap(16);
    for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8]]) map.raise(x, y);
    const world = new World(map, 3, rivalIs(persona));
    startScripts(world, rx);
    world.walkers.push(new Walker(1, 7, 7, 1, RIVAL));
    world.step();
    expect(world.buildings[0]?.level).toBe(BuildingLevel.Hut);
    world.tribes[RIVAL].mana = MAX_MANA;
    return world;
}

/**
 * Player castle on a flat area at (6,6), rival hut on flat land at (17,17):
 * close enough to matter, far enough apart not to touch.
 */
function frontWorld(persona: string): World {
    const map = new Heightmap(24);
    for (let y = 3; y <= 10; y++) for (let x = 3; x <= 10; x++) map.raise(x, y);
    for (let y = 15; y <= 20; y++) for (let x = 15; x <= 20; x++) map.raise(x, y);
    const world = new World(map, 4, rivalIs(persona));
    startScripts(world, rx);
    world.walkers.push(new Walker(1, 6, 6, 5, PLAYER), new Walker(2, 17, 17, 3, RIVAL));
    world.step();
    expect(world.buildings.map((b) => b.tribe).sort()).toEqual([PLAYER, RIVAL]);
    return world;
}

/** Powers the rival casts in `ticks` ticks with full mana and no walkers about. */
function rivalCasts(world: World, ticks: number): string[] {
    const casts: string[] = [];
    world.god(PLAYER).on('power', (e) => { if (e.tribe === RIVAL) casts.push(e.power); });
    for (let i = 0; i < ticks; i++) {
        world.tribes[RIVAL].mana = MAX_MANA;
        world.step();
        world.walkers.length = 0;
    }
    return casts;
}

describe.each(PERSONAS.map((p) => p.name))('the %s persona', (persona) => {
    it('starts and keeps running', () => {
        const world = new World(generateIsland(32, 5), 5, rivalIs(persona));
        const [host] = startScripts(world, rx);
        world.spawnWalkers(10, RIVAL);
        world.spawnWalkers(10, PLAYER);
        for (let i = 0; i < 600; i++) world.step();
        expect(host.state).toBe('running');
    });

    it('levels the land so its settlement grows', () => {
        const world = rivalHutWorld(persona);
        for (let i = 0; i < 1500; i++) world.step();
        const levels = world.buildings.filter((b) => b.tribe === RIVAL).reduce((sum, b) => sum + b.level, 0);
        expect(levels).toBeGreaterThan(BuildingLevel.Hut + 1);
    });

    it('keeps its mana reserve and never goes negative', () => {
        const reserve = constant(persona, 'MANA_RESERVE');
        const world = new World(generateIsland(48, 7), 7, rivalIs(persona));
        startScripts(world, rx);
        world.spawnWalkers(10, RIVAL);
        world.spawnWalkers(10, PLAYER);
        for (let i = 0; i < 2000; i++) {
            const before = world.tribes[RIVAL].mana;
            world.step();
            const after = world.tribes[RIVAL].mana;
            if (after < before) expect(after).toBeGreaterThanOrEqual(reserve - 1e-9);
            expect(after).toBeGreaterThanOrEqual(0);
        }
    });

    it('never damages a building by shaping the land', () => {
        const world = new World(generateIsland(48, 9), 9, rivalIs(persona));
        startScripts(world, rx);
        world.spawnWalkers(15, RIVAL);
        world.spawnWalkers(15, PLAYER);
        for (let i = 0; i < 300; i++) world.step();
        world.tribes[RIVAL].mana = MAX_MANA;
        const levels = new Map(world.buildings.map((b) => [b.id, b.level]));
        const cast: string[] = [];
        world.god(PLAYER).on('power', (e) => { if (e.tribe === RIVAL) cast.push(e.power); });
        // No walkers, so no raids: only the god changes anything from here.
        world.walkers.length = 0;
        for (let i = 0; i < 500; i++) {
            world.step();
            world.walkers.length = 0;
            if (cast.some((p) => p !== 'beacon')) return; // a strike is meant to damage
            for (const b of world.buildings) {
                const was = levels.get(b.id);
                if (was !== undefined) expect(b.level).toBeGreaterThanOrEqual(was);
                levels.set(b.id, b.level);
            }
        }
    });
});

describe('the warlord', () => {
    it('sends a strong walker against an enemy building too far away to raid by itself', () => {
        // All land, nowhere flat (so the walker can't settle), except an enemy hut's tile.
        const map = new Heightmap(32);
        for (let y = 1; y <= 31; y++) for (let x = 1; x <= 31; x++) map.raise(x, y);
        for (let y = 2; y < 31; y++) for (let x = 2; x < 31; x++) if ((x + y) % 2 === 0) map.raise(x, y);
        map.raise(26, 25);
        map.raise(25, 26);
        // Only the orders: no powers (with this much mana it would earthquake the hut
        // first) and no land edits (it would flatten a spot for the walker to settle).
        const source = PERSONA_SCRIPTS.warlord
            .replace(/const POWER_USE = [0-9.]+/, 'const POWER_USE = 0')
            .replace(/const THINK_EVERY = [0-9]+/, 'const THINK_EVERY = 1000000');
        const world = new World(map, 1, [{ kind: 'human' }, { kind: 'script', source }]);
        startScripts(world, rx);
        world.buildings.push(new Building(1, 25, 25, BuildingLevel.Hut, 1, PLAYER));
        world.walkers.push(new Walker(1, 3, 3, 10, RIVAL));
        for (let t = 0; t < 800 && world.buildings[0]?.tribe !== RIVAL; t++) {
            world.tribes[RIVAL].mana = MAX_MANA; // it only sends walkers with mana to spare
            world.step();
        }
        expect(world.god(RIVAL).logs.some((l) => l.includes('walker 1 (10) marches on (25, 25)'))).toBe(true);
        expect(world.buildings[0]?.tribe).toBe(RIVAL);
    });

    it('tells its people to raid sooner and further', () => {
        const world = rivalHutWorld('warlord');
        const policy = world.god(RIVAL).policy;
        expect(policy.raidAfter).toBe(constant('warlord', 'RAID_AFTER'));
        expect(policy.raidRange).toBe(constant('warlord', 'RAID_RANGE'));
    });
});

describe('the tyrant', () => {
    const POLICY_EVERY = constant('tyrant', 'POLICY_EVERY');
    /** One of the tyrant's policy settings, e.g. ALL_OUT. */
    function policyConstant(name: string): { raidAfter: number; raidRange: number } {
        const match = PERSONA_SCRIPTS.tyrant.match(new RegExp(`const ${name} = \\{ raidAfter: (\\d+), raidRange: (\\d+) \\}`));
        if (!match) throw new Error(`tyrant.js has no ${name}`);
        return { raidAfter: Number(match[1]), raidRange: Number(match[2]) };
    }

    it('goes all out once it outnumbers the enemy, and holds back once it is behind', () => {
        const world = frontWorld('tyrant');
        const castle = world.buildings.find((b) => b.tribe === PLAYER)!;
        const run = (enemyPeople: number) => {
            for (let i = 0; i < POLICY_EVERY; i++) {
                castle.population = enemyPeople;
                world.step();
                world.walkers.length = 0; // only the buildings count
            }
        };
        run(0); // an empty enemy castle
        expect(world.god(RIVAL).logs.some((l) => l.endsWith('we outnumber them: all out'))).toBe(true);
        expect(world.god(RIVAL).policy).toMatchObject(policyConstant('ALL_OUT'));
        run(40); // a crowded one
        expect(world.god(RIVAL).logs.some((l) => l.endsWith('we are behind: holding back'))).toBe(true);
        expect(world.god(RIVAL).policy).toMatchObject(policyConstant('HOLD_BACK'));
    });

    it('swamps the enemy\'s best building when it can\'t afford an earthquake', () => {
        const world = frontWorld('tyrant');
        const castle = world.buildings.find((b) => b.tribe === PLAYER)!;
        const casts: string[] = [];
        world.god(PLAYER).on('power', (e) => { if (e.tribe === RIVAL) casts.push(e.power); });
        for (let i = 0; i < 1000 && !casts.includes('swamp'); i++) {
            world.tribes[RIVAL].mana = 110; // a swamp, but not an earthquake
            world.step();
            world.walkers.length = 0;
        }
        expect(casts).toContain('swamp');
        expect(casts).not.toContain('earthquake');
        expect(world.god(RIVAL).logs.some((l) => l.includes(`swamp around the enemy at (${castle.tx}, ${castle.ty})`))).toBe(true);
    });
});

describe('the seedling', () => {
    it('never casts a power', () => {
        expect(rivalCasts(frontWorld('seedling'), 1000)).toEqual([]);
    });

    it('tells its people to stay close to home', () => {
        const world = rivalHutWorld('seedling');
        const policy = world.god(RIVAL).policy;
        expect(policy.raidAfter).toBe(constant('seedling', 'RAID_AFTER'));
        expect(policy.raidRange).toBe(constant('seedling', 'RAID_RANGE'));
    });

    it('spends more slowly than the builder', () => {
        const seedling = rivalHutWorld('seedling');
        const builder = rivalHutWorld('builder');
        for (let i = 0; i < 300; i++) {
            seedling.step();
            builder.step();
        }
        expect(seedling.tribes[RIVAL].mana).toBeGreaterThan(builder.tribes[RIVAL].mana);
    });
});
