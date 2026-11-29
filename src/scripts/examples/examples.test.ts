// The example scripts shown in SCRIPTING.md, run for real so the docs stay true.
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
