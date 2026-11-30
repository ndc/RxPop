import { describe, expect, it } from 'vitest';
import { Heightmap } from './heightmap';
import { ORDER_COST, Walker } from './walker';
import { World } from './world';
import { Building } from './building';
import { BuildingLevel } from './flatness';
import { RAID_AFTER_TICKS, chooseRaidTargets } from './combat';
import { pullToBeacons } from './powers';
import { type Controller, PLAYER, RIVAL, TribeState } from './tribe';

const TWO_HUMANS: Controller[] = [{ kind: 'human' }, { kind: 'human' }];

/** A 16-tile map whose tiles 1..14 are all flat land: a walker settles wherever it stops. */
function flatWorld(): World {
    const map = new Heightmap(16);
    for (let y = 1; y <= 15; y++) for (let x = 1; x <= 15; x++) map.raise(x, y);
    return new World(map, 1, TWO_HUMANS);
}

/** A 16-tile map that is all land but nowhere flat, so walkers can't settle. */
function bumpyWorld(): World {
    const map = new Heightmap(16);
    for (let y = 1; y <= 15; y++) for (let x = 1; x <= 15; x++) map.raise(x, y);
    for (let y = 2; y < 15; y++) for (let x = 2; x < 15; x++) if ((x + y) % 2 === 0) map.raise(x, y);
    return new World(map, 1, TWO_HUMANS);
}

describe('World.orderWalker', () => {
    it('charges ORDER_COST and sends the walker to the tile', () => {
        const world = bumpyWorld();
        const w = new Walker(1, 3, 3, 1, RIVAL);
        world.walkers.push(w);
        const mana = world.tribes[RIVAL].mana;
        expect(world.orderWalker(RIVAL, 1, 12, 12)).toEqual({ ok: true, cost: ORDER_COST });
        expect(world.tribes[RIVAL].mana).toBe(mana - ORDER_COST);
        expect(w.isOrdered).toBe(true);
        expect(w.seeking).toEqual({ tx: 12, ty: 12 });
    });

    it('refuses, charging nothing, another tribe\'s walker, an unknown walker or water', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 3, 3, 1, RIVAL));
        const mana = world.mana;
        expect(world.orderWalker(PLAYER, 1, 5, 5)).toEqual({ ok: false, cost: 0, reason: 'target' });
        expect(world.orderWalker(PLAYER, 99, 5, 5)).toEqual({ ok: false, cost: 0, reason: 'target' });
        world.walkers.push(new Walker(2, 3, 3, 1, PLAYER));
        expect(world.orderWalker(PLAYER, 2, 0, 0)).toEqual({ ok: false, cost: 0, reason: 'target' }); // sea
        expect(world.orderWalker(PLAYER, 2, -4, 99)).toEqual({ ok: false, cost: 0, reason: 'target' });
        expect(world.mana).toBe(mana);
    });

    it('refuses when the tribe can\'t afford it', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 3, 3));
        world.mana = ORDER_COST - 1;
        expect(world.orderWalker(PLAYER, 1, 5, 5)).toEqual({ ok: false, cost: 0, reason: 'mana' });
        expect(world.walkers[0].isOrdered).toBe(false);
    });

    it('dismissing an order is free and sends the walker back to wandering', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 3, 3));
        expect(world.dismissWalker(PLAYER, 1)).toEqual({ ok: false, cost: 0, reason: 'target' }); // no order
        world.orderWalker(PLAYER, 1, 12, 12);
        const mana = world.mana;
        expect(world.dismissWalker(PLAYER, 1)).toEqual({ ok: true, cost: 0 });
        expect(world.mana).toBe(mana);
        expect(world.walkers[0].isOrdered).toBe(false);
        expect(world.walkers[0].seeking).toBeNull();
    });
});

describe('an ordered walker', () => {
    it('walks past good land and settles only where it was sent', () => {
        const world = flatWorld();
        world.walkers.push(new Walker(1, 3, 3, 2));
        world.orderWalker(PLAYER, 1, 12, 3);
        for (let t = 0; t < 300 && world.walkers.length > 0; t++) world.step();
        expect(world.walkers).toHaveLength(0);
        expect(world.buildings.map((b) => [b.tx, b.ty, b.population])).toEqual([[12, 3, 2]]);
    });

    it('is left alone by raid targeting and the beacon', () => {
        const ordered = new Walker(1, 5, 5);
        ordered.homelessTicks = RAID_AFTER_TICKS;
        ordered.order(2, 2);
        const enemy = new Building(2, 7, 7, BuildingLevel.Hut, 1, RIVAL);
        chooseRaidTargets([ordered], [enemy]);
        expect(ordered.seeking).toEqual({ tx: 2, ty: 2 });

        const tribe = new TribeState(PLAYER, { kind: 'human' });
        tribe.beacon = { tx: 14, ty: 14 };
        pullToBeacons([ordered], [tribe]);
        expect(ordered.seeking).toEqual({ tx: 2, ty: 2 });
        expect(ordered.isOrdered).toBe(true);
    });

    it('is no longer under orders once given a plain goal', () => {
        const w = new Walker(1, 5, 5);
        w.order(5, 6);
        w.seek(9, 9);
        expect(w.isOrdered).toBe(false);
    });

    it('keeps its order through a save', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 3, 3));
        world.orderWalker(PLAYER, 1, 12, 12);
        world.step();
        const restored = World.fromSnapshot(JSON.parse(JSON.stringify(world.snapshot())));
        expect(restored.walkers[0].isOrdered).toBe(true);
        expect(restored.walkers[0].seeking).toEqual({ tx: 12, ty: 12 });
        for (let t = 0; t < 50; t++) { world.step(); restored.step(); }
        expect(restored.snapshot()).toEqual(world.snapshot());
    });

    it('reads an older save without orders as not ordered', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 3, 3));
        const snapshot = world.snapshot();
        delete snapshot.walkers[0].ordered;
        snapshot.walkers[0].goal = { tx: 9, ty: 9 };
        expect(World.fromSnapshot(snapshot).walkers[0].isOrdered).toBe(false);
    });
});
