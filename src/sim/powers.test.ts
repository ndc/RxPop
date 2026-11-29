import { describe, expect, it } from 'vitest';
import { Heightmap } from './heightmap';
import { Walker } from './walker';
import { World } from './world';
import { STARTING_MANA } from './mana';
import { BEACON_RADIUS, POWER_COSTS, pullToBeacons } from './powers';
import { type Controller, PLAYER, RIVAL } from './tribe';

const TWO_HUMANS: Controller[] = [{ kind: 'human' }, { kind: 'human' }];

/** A 24-tile map that is all land (tiles 1..22) but nowhere flat, so walkers keep walking. */
function bumpyWorld(): World {
    const map = new Heightmap(24);
    for (let y = 1; y <= 23; y++) for (let x = 1; x <= 23; x++) map.raise(x, y);
    for (let y = 2; y < 23; y++) for (let x = 2; x < 23; x++) if ((x + y) % 2 === 0) map.raise(x, y);
    return new World(map, 1, TWO_HUMANS);
}

const chebyshev = (w: Walker, t: { tx: number; ty: number }): number =>
    Math.max(Math.abs(w.tileX - t.tx), Math.abs(w.tileY - t.ty));

describe('castPower', () => {
    it('charges the tribe that casts', () => {
        const world = bumpyWorld();
        expect(world.castPower(RIVAL, 'beacon', 10, 10)).toEqual({ ok: true, cost: POWER_COSTS.beacon });
        expect(world.tribes[RIVAL].mana).toBe(STARTING_MANA - POWER_COSTS.beacon);
        expect(world.tribes[PLAYER].mana).toBe(STARTING_MANA);
    });

    it('refuses, charging nothing, when the tribe can\'t afford it', () => {
        const world = bumpyWorld();
        world.mana = POWER_COSTS.beacon - 1;
        expect(world.castPower(PLAYER, 'beacon', 10, 10)).toEqual({ ok: false, cost: 0, reason: 'mana' });
        expect(world.mana).toBe(POWER_COSTS.beacon - 1);
        expect(world.tribes[PLAYER].beacon).toBeNull();
    });

    it('rejects an unknown tribe', () => {
        expect(() => bumpyWorld().castPower(5, 'beacon', 10, 10)).toThrow(RangeError);
    });
});

describe('beacon', () => {
    it('is placed on land and can be moved', () => {
        const world = bumpyWorld();
        world.castPower(PLAYER, 'beacon', 5, 5);
        world.castPower(PLAYER, 'beacon', 15, 12);
        expect(world.tribes[PLAYER].beacon).toEqual({ tx: 15, ty: 12 });
    });

    it('can\'t be placed in the sea or off the map', () => {
        const world = bumpyWorld();
        expect(world.castPower(PLAYER, 'beacon', 0, 0)).toEqual({ ok: false, cost: 0, reason: 'target' });
        expect(world.castPower(PLAYER, 'beacon', 40, 3).ok).toBe(false);
        expect(world.mana).toBe(STARTING_MANA);
    });

    it('gathers the tribe\'s walkers', () => {
        const world = bumpyWorld();
        for (const [x, y] of [[2, 2], [20, 3], [3, 20], [20, 20]]) world.walkers.push(new Walker(world.walkers.length + 1, x, y, 50));
        world.castPower(PLAYER, 'beacon', 11, 11);
        for (let i = 0; i < 300; i++) world.step();
        for (const w of world.walkers) expect(chebyshev(w, { tx: 11, ty: 11 })).toBeLessThanOrEqual(BEACON_RADIUS + 1);
    });

    it('only pulls its own tribe', () => {
        const world = bumpyWorld();
        const rival = new Walker(1, 20, 20, 50, RIVAL);
        world.walkers.push(rival);
        world.castPower(PLAYER, 'beacon', 3, 3);
        for (let i = 0; i < 20; i++) world.step();
        expect(rival.seeking).toBeNull();
    });

    it('does not call back walkers out raiding', () => {
        const world = bumpyWorld();
        world.castPower(PLAYER, 'beacon', 3, 3);
        const raider = new Walker(1, 15, 15, 50, PLAYER);
        raider.seek(18, 18); // heading for an enemy building
        const idle = new Walker(2, 15, 15, 50, PLAYER);
        pullToBeacons([raider, idle], world.tribes);
        expect(raider.seeking).toEqual({ tx: 18, ty: 18 });
        expect(idle.seeking).toEqual({ tx: 3, ty: 3 });
    });
});

describe('events', () => {
    it('a cast power is recorded with its caster', () => {
        const world = bumpyWorld();
        world.castPower(RIVAL, 'beacon', 9, 8);
        expect(world.events).toContainEqual({ kind: 'power', power: 'beacon', tx: 9, ty: 8, tribe: RIVAL });
    });

    it('a refused cast records nothing', () => {
        const world = bumpyWorld();
        world.castPower(RIVAL, 'beacon', 0, 0); // sea
        expect(world.events).toHaveLength(0);
    });

    it('a terraform edit is recorded with its tribe; a no-op edit is not', () => {
        const world = bumpyWorld();
        world.terraform(6, 6, 'raise', RIVAL);
        world.terraform(0, 0, 'lower', RIVAL); // already at sea level
        expect(world.events).toEqual([{ kind: 'terraform', x: 6, y: 6, action: 'raise', tribe: RIVAL }]);
    });
});
