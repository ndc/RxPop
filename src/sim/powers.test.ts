import { describe, expect, it } from 'vitest';
import { Heightmap } from './heightmap';
import { DROWN_LOSS_TICKS, Walker } from './walker';
import { World } from './world';
import { STARTING_MANA } from './mana';
import { BEACON_RADIUS, EARTHQUAKE_RADIUS, POWER_COSTS, SWAMP_RADIUS, pullToBeacons } from './powers';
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

describe('removeBeacon', () => {
    it('takes the beacon down for free', () => {
        const world = bumpyWorld();
        world.castPower(PLAYER, 'beacon', 5, 5);
        const mana = world.mana;
        expect(world.removeBeacon(PLAYER)).toEqual({ ok: true, cost: 0 });
        expect(world.tribes[PLAYER].beacon).toBeNull();
        expect(world.mana).toBe(mana);
    });

    it('works with no mana, and is refused when there is no beacon', () => {
        const world = bumpyWorld();
        expect(world.removeBeacon(PLAYER)).toEqual({ ok: false, cost: 0, reason: 'target' });
        world.castPower(PLAYER, 'beacon', 5, 5);
        world.mana = 0;
        expect(world.removeBeacon(PLAYER).ok).toBe(true);
    });

    it('lets walkers heading for it wander again, but not ordered walkers or raiders', () => {
        const world = bumpyWorld();
        world.castPower(PLAYER, 'beacon', 3, 3);
        const called = new Walker(1, 15, 15, 50, PLAYER);
        const ordered = new Walker(2, 15, 15, 50, PLAYER);
        const raider = new Walker(3, 15, 15, 50, PLAYER);
        const rival = new Walker(4, 15, 15, 50, RIVAL);
        pullToBeacons([called], world.tribes);
        ordered.order(3, 3);
        raider.seek(18, 18);
        rival.seek(3, 3);
        world.walkers.push(called, ordered, raider, rival);
        world.removeBeacon(PLAYER);
        expect(called.seeking).toBeNull();
        expect(ordered.seeking).toEqual({ tx: 3, ty: 3 });
        expect(raider.seeking).toEqual({ tx: 18, ty: 18 });
        expect(rival.seeking).toEqual({ tx: 3, ty: 3 });
    });

    it('leaves other tribes\' beacons alone', () => {
        const world = bumpyWorld();
        world.castPower(RIVAL, 'beacon', 9, 9);
        world.castPower(PLAYER, 'beacon', 5, 5);
        world.removeBeacon(PLAYER);
        expect(world.tribes[RIVAL].beacon).toEqual({ tx: 9, ty: 9 });
    });

    it('rejects an unknown tribe', () => {
        expect(() => bumpyWorld().removeBeacon(5)).toThrow(RangeError);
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

describe('earthquake', () => {
    /** A wide flat plateau at height 3 (tiles 3..20), on a 24-tile map. */
    function plateauWorld(): World {
        const map = new Heightmap(24);
        for (let i = 0; i < 3; i++) for (let y = 3; y <= 21; y++) for (let x = 3; x <= 21; x++) map.raise(x, y);
        return new World(map, 5, TWO_HUMANS);
    }

    /** Every corner whose height differs between two maps. */
    function changedCorners(a: Heightmap, b: Heightmap): Array<[number, number]> {
        const out: Array<[number, number]> = [];
        for (let y = 0; y <= a.size; y++) for (let x = 0; x <= a.size; x++) if (a.get(x, y) !== b.get(x, y)) out.push([x, y]);
        return out;
    }

    it(`costs ${POWER_COSTS.earthquake} mana and is refused when unaffordable`, () => {
        const world = plateauWorld();
        world.mana = POWER_COSTS.earthquake - 1;
        expect(world.castPower(PLAYER, 'earthquake', 12, 12)).toEqual({ ok: false, cost: 0, reason: 'mana' });
        world.mana = 500;
        expect(world.castPower(PLAYER, 'earthquake', 12, 12)).toEqual({ ok: true, cost: POWER_COSTS.earthquake });
        expect(world.mana).toBe(500 - POWER_COSTS.earthquake);
    });

    it('can\'t be cast off the map', () => {
        const world = plateauWorld();
        world.mana = 500;
        expect(world.castPower(PLAYER, 'earthquake', -1, 5).reason).toBe('target');
        expect(world.castPower(PLAYER, 'earthquake', 24, 5).reason).toBe('target');
    });

    it(`shakes the land only within ${EARTHQUAKE_RADIUS} tiles of the target`, () => {
        const world = plateauWorld();
        world.mana = 500;
        const before = world.heightmap.clone();
        world.castPower(PLAYER, 'earthquake', 12, 12);
        const changed = changedCorners(before, world.heightmap);
        expect(changed.length).toBeGreaterThan(5);
        for (const [x, y] of changed) {
            expect(x).toBeGreaterThanOrEqual(12 - EARTHQUAKE_RADIUS);
            expect(x).toBeLessThanOrEqual(13 + EARTHQUAKE_RADIUS);
            expect(y).toBeGreaterThanOrEqual(12 - EARTHQUAKE_RADIUS);
            expect(y).toBeLessThanOrEqual(13 + EARTHQUAKE_RADIUS);
        }
    });

    it('keeps the slope rule', () => {
        const world = plateauWorld();
        world.mana = 500;
        for (const [tx, ty] of [[12, 12], [5, 5], [20, 6]]) {
            world.castPower(PLAYER, 'earthquake', tx, ty);
            world.mana = 500;
        }
        const m = world.heightmap;
        for (let y = 0; y < m.corners; y++) {
            for (let x = 0; x < m.corners; x++) {
                for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
                    if (m.inBounds(x + dx, y + dy)) expect(Math.abs(m.get(x, y) - m.get(x + dx, y + dy))).toBeLessThanOrEqual(1);
                }
            }
        }
    });

    it('breaks up a castle standing in it', () => {
        const world = plateauWorld();
        world.walkers.push(new Walker(1, 12, 12, 5, RIVAL));
        world.step();
        const castle = world.buildings[0];
        expect(castle.level).toBe(4);
        world.mana = 500;
        world.castPower(PLAYER, 'earthquake', 12, 12);
        world.step();
        const after = world.buildings.find((b) => b.id === castle.id);
        expect(after === undefined || after.level < 4).toBe(true);
    });

    it('shakes the same way from the same seed', () => {
        const run = () => {
            const world = plateauWorld();
            world.mana = 500;
            world.castPower(PLAYER, 'earthquake', 10, 14);
            return world.heightmap.version + ':' + world.heightmap.get(10, 14);
        };
        expect(run()).toBe(run());
    });
});

describe('swamp', () => {
    /** Flat land at height 2 (tiles 2..17) on a 20-tile map: walkers could settle anywhere. */
    function flatWorld(): World {
        const map = new Heightmap(20);
        for (let i = 0; i < 2; i++) for (let y = 2; y <= 18; y++) for (let x = 2; x <= 18; x++) map.raise(x, y);
        const world = new World(map, 1, TWO_HUMANS);
        world.mana = 500;
        return world;
    }

    it(`turns land within ${SWAMP_RADIUS} tiles into swamp for ${POWER_COSTS.swamp} mana`, () => {
        const world = flatWorld();
        expect(world.castPower(PLAYER, 'swamp', 10, 10)).toEqual({ ok: true, cost: POWER_COSTS.swamp });
        expect(world.isSwamp(10, 10)).toBe(true);
        expect(world.isSwamp(10 + SWAMP_RADIUS, 10 - SWAMP_RADIUS)).toBe(true);
        expect(world.isSwamp(10 + SWAMP_RADIUS + 1, 10)).toBe(false);
    });

    it('is refused, at no cost, where there is no land to turn', () => {
        const world = flatWorld();
        expect(world.castPower(PLAYER, 'swamp', 0, 0)).toEqual({ ok: true, cost: POWER_COSTS.swamp }); // reaches land at 2
        const sea = new World(new Heightmap(12), 1, TWO_HUMANS);
        sea.mana = 500;
        expect(sea.castPower(PLAYER, 'swamp', 6, 6)).toEqual({ ok: false, cost: 0, reason: 'target' });
        expect(sea.mana).toBe(500);
    });

    it('swallows walkers that step into it', () => {
        const world = flatWorld();
        world.castPower(PLAYER, 'swamp', 10, 10);
        const victim = new Walker(1, 10, 10, 5, RIVAL);
        victim.settleDelay = 1000;
        world.walkers.push(victim);
        world.step();
        expect(world.walkers).toHaveLength(0);
        expect(world.populationOf(RIVAL)).toBe(0);
    });

    it('nothing is ever built on it', () => {
        const world = flatWorld();
        world.castPower(PLAYER, 'swamp', 10, 10);
        // Walkers all around the swamp settle wherever they can, but never on it.
        for (const [x, y] of [[7, 10], [13, 10], [10, 7], [10, 13], [7, 7], [13, 13]]) {
            world.walkers.push(new Walker(world.walkers.length + 1, x, y, 1, PLAYER));
        }
        for (let i = 0; i < 300; i++) world.step();
        expect(world.buildings.length).toBeGreaterThan(0);
        for (const b of world.buildings) expect(world.isSwamp(b.tx, b.ty)).toBe(false);
    });

    it('spares tiles with buildings on them', () => {
        const world = flatWorld();
        world.walkers.push(new Walker(1, 10, 10, 1, PLAYER));
        world.step(); // a castle at (10,10) claiming 8..12
        world.castPower(RIVAL, 'swamp', 10, 10);
        expect(world.isSwamp(10, 10)).toBe(false);
        expect(world.buildings).toHaveLength(1);
    });

    it('drains when the land under it is reshaped', () => {
        const world = flatWorld();
        world.castPower(PLAYER, 'swamp', 10, 10);
        const version = world.swampVersion;
        world.heightmap.raise(11, 11); // a corner of tiles (10..11, 10..11)
        world.step();
        expect(world.isSwamp(10, 10)).toBe(false);
        expect(world.isSwamp(11, 11)).toBe(false);
        expect(world.isSwamp(8, 8)).toBe(true); // untouched swamp stays
        expect(world.swampVersion).not.toBe(version);
    });
});

describe('flood', () => {
    /**
     * Two plateaus on a 24-tile map: a low one at height 1 (tiles 2..7) and a
     * high one at height 3 (tiles 13..20). A walker settles a building on each.
     */
    function twoPlateaus(): World {
        const map = new Heightmap(24);
        for (let y = 2; y <= 8; y++) for (let x = 2; x <= 8; x++) map.raise(x, y);
        for (let i = 0; i < 3; i++) for (let y = 13; y <= 21; y++) for (let x = 13; x <= 21; x++) map.raise(x, y);
        const world = new World(map, 1, TWO_HUMANS);
        world.walkers.push(new Walker(1, 5, 5, 3, RIVAL), new Walker(2, 17, 17, 3, PLAYER));
        world.step();
        expect(world.buildings).toHaveLength(2);
        world.mana = 500;
        return world;
    }

    it(`costs ${POWER_COSTS.flood} mana and is refused when unaffordable`, () => {
        const world = twoPlateaus();
        world.mana = POWER_COSTS.flood - 1;
        expect(world.castPower(PLAYER, 'flood', 10, 10)).toEqual({ ok: false, cost: 0, reason: 'mana' });
        world.mana = 500;
        expect(world.castPower(PLAYER, 'flood', 10, 10)).toEqual({ ok: true, cost: POWER_COSTS.flood });
    });

    it('lowers every corner above sea level by one, keeping the slope rule', () => {
        const world = twoPlateaus();
        const before = world.heightmap.clone();
        world.castPower(PLAYER, 'flood', 10, 10);
        const m = world.heightmap;
        for (let y = 0; y < m.corners; y++) {
            for (let x = 0; x < m.corners; x++) {
                expect(m.get(x, y)).toBe(Math.max(0, before.get(x, y) - 1));
                if (m.inBounds(x + 1, y)) expect(Math.abs(m.get(x, y) - m.get(x + 1, y))).toBeLessThanOrEqual(1);
                if (m.inBounds(x, y + 1)) expect(Math.abs(m.get(x, y) - m.get(x, y + 1))).toBeLessThanOrEqual(1);
            }
        }
    });

    it('drowns low settlements and spares high ones', () => {
        const world = twoPlateaus();
        const low = world.buildings.find((b) => b.tribe === RIVAL)!;
        const high = world.buildings.find((b) => b.tribe === PLAYER)!;
        world.castPower(PLAYER, 'flood', 10, 10);
        world.step();
        expect(world.buildings).not.toContain(low);
        for (let i = 0; i < 3 * DROWN_LOSS_TICKS; i++) world.step();
        expect(world.populationOf(RIVAL)).toBe(0); // the people drowned with it
        expect(world.buildings).toContain(high);
        expect(high.level).toBe(4); // still on flat land, one step lower
    });

    it('hurts everyone, the caster too', () => {
        const world = twoPlateaus();
        world.tribes[RIVAL].mana = 500;
        expect(world.castPower(RIVAL, 'flood', 5, 5).ok).toBe(true); // the rival floods its own low land
        for (let i = 0; i < 1 + 3 * DROWN_LOSS_TICKS; i++) world.step();
        expect(world.populationOf(RIVAL)).toBe(0);
    });
});
