// The example scripts shown in docs/scripting.md, run for real so the docs stay true.
import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import { Heightmap } from '../../sim/heightmap';
import { BuildingLevel } from '../../sim/flatness';
import { Walker } from '../../sim/walker';
import { World } from '../../sim/world';
import { MAX_MANA } from '../../sim/mana';
import { PLAYER, RIVAL } from '../../sim/tribe';
import { startScripts } from '../../script/host';
import defender from './defender.js?raw';
import gardener from './gardener.js?raw';
import raider from './raider.js?raw';
import commander from './commander.js?raw';
import { ORDER_COST } from '../../sim/walker';
import { Building } from '../../sim/building';
import { RAID_RANGE } from '../../sim/combat';

/** The player has a hut on the lone flat tile (7,7) and runs `source`. */
function playerHutWorld(source: string): World {
    const map = new Heightmap(16);
    for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8]]) map.raise(x, y);
    const world = new World(map, 1, [{ kind: 'script', source }, { kind: 'human' }]);
    const [host] = startScripts(world, rx);
    expect(host.state).toBe('running');
    world.walkers.push(new Walker(1, 7, 7, 3, PLAYER));
    world.step();
    world.tribes[PLAYER].mana = MAX_MANA;
    return world;
}

const errors = (world: World) => world.god(PLAYER).logs.filter((l) => /error|disabled|failed/.test(l));

describe('defender.js', () => {
    it('plants the beacon on a building under attack, at most once per cooldown', () => {
        const world = playerHutWorld(defender);
        world.walkers.push(new Walker(2, 7, 7, 1, RIVAL)); // a weak raid
        world.step();
        expect(world.tribes[PLAYER].beacon).toEqual({ tx: 7, ty: 7 });
        expect(world.god(PLAYER).logs.at(-1)).toMatch(/raid on \(7, 7\) was repelled: rallying there/);

        const manaAfterFirst = world.tribes[PLAYER].mana;
        world.walkers.push(new Walker(3, 7, 7, 1, RIVAL)); // another raid, within the cooldown
        world.step();
        expect(world.tribes[PLAYER].mana).toBeGreaterThanOrEqual(manaAfterFirst); // no second cast
        expect(errors(world)).toEqual([]);
    });
});

describe('gardener.js', () => {
    it('grows the smallest building without any RxJS', () => {
        const world = playerHutWorld(gardener);
        for (let i = 0; i < 1200; i++) {
            world.step();
            world.walkers.length = 0; // keep released walkers from crowding the hut
        }
        const hut = world.buildings.find((b) => b.tx === 7 && b.ty === 7);
        expect(hut!.level).toBeGreaterThan(BuildingLevel.Hut);
        expect(errors(world)).toEqual([]);
    });
});

describe('raider.js', () => {
    it('sends a strong walker to capture an enemy building too far away to raid by itself', () => {
        // All land, nowhere flat (so the walker can't settle), except a rival hut's tile.
        const map = new Heightmap(32);
        for (let y = 1; y <= 31; y++) for (let x = 1; x <= 31; x++) map.raise(x, y);
        for (let y = 2; y < 31; y++) for (let x = 2; x < 31; x++) if ((x + y) % 2 === 0) map.raise(x, y);
        map.raise(26, 25);
        map.raise(25, 26);
        const world = new World(map, 1, [{ kind: 'script', source: raider }, { kind: 'human' }]);
        const [host] = startScripts(world, rx);
        expect(host.state).toBe('running');
        world.buildings.push(new Building(1, 25, 25, BuildingLevel.Hut, 1, RIVAL));
        world.walkers.push(new Walker(1, 3, 3, 10, PLAYER));
        expect(22).toBeGreaterThan(RAID_RANGE); // it would never go by itself

        for (let t = 0; t < 800 && world.buildings[0]?.tribe !== PLAYER; t++) world.step();
        expect(world.buildings[0]?.tribe).toBe(PLAYER);
        expect(world.god(PLAYER).logs).toContain('[40] walker 1 (10) marches on (25, 25)');
        expect(errors(world)).toEqual([]);
    });
});

describe('commander.js', () => {
    it('turns your commands into orders, dismissals and policy changes', () => {
        const map = new Heightmap(16);
        for (let y = 1; y <= 15; y++) for (let x = 1; x <= 15; x++) map.raise(x, y);
        for (let y = 2; y < 15; y++) for (let x = 2; x < 15; x++) if ((x + y) % 2 === 0) map.raise(x, y);
        const world = new World(map, 1, [{ kind: 'script', source: commander }, { kind: 'human' }]);
        startScripts(world, rx);
        world.walkers.push(new Walker(1, 3, 3, 2, PLAYER), new Walker(2, 4, 4, 5, PLAYER));
        const mana = world.mana;

        expect(world.issueCommand(PLAYER, 'click', 12, 12)).toBe(true);
        world.step();
        expect(world.walkers.find((w) => w.id === 2)).toMatchObject({ isOrdered: true, seeking: { tx: 12, ty: 12 } });
        expect(world.mana).toBe(mana - ORDER_COST);

        world.issueCommand(PLAYER, 'rightClick', 0, 0);
        world.step();
        expect(world.walkers.some((w) => w.isOrdered)).toBe(false);

        world.issueCommand(PLAYER, 'key', 5, 5);
        world.step();
        expect(world.tribes[PLAYER].policy.raidRange).toBe(0);
        expect(errors(world)).toEqual([]);
    });
});
