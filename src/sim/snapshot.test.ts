import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import { Heightmap, SeededRandom, generateIsland, mulberry32 } from './heightmap';
import { World } from './world';
import { findStartPositions } from './startPositions';
import { type Controller, PLAYER, RIVAL } from './tribe';
import { startScripts } from '../script/host';

const TWO_HUMANS: Controller[] = [{ kind: 'human' }, { kind: 'human' }];

/** A busy game: both tribes settled, land reshaped, a beacon, a swamp, a fight or two. */
function busyWorld(controllers: Controller[] = TWO_HUMANS): World {
    const map = generateIsland(40, 21);
    const world = new World(map, 21, controllers);
    const [p, r] = findStartPositions(map)!;
    world.spawnWalkersNear(12, PLAYER, p.tx, p.ty);
    world.spawnWalkersNear(12, RIVAL, r.tx, r.ty);
    world.tribes[PLAYER].mana = 500;
    world.tribes[RIVAL].mana = 500;
    world.castPower(PLAYER, 'beacon', r.tx, r.ty); // send the player's people at the rival
    world.castPower(RIVAL, 'swamp', Math.round((p.tx + r.tx) / 2), Math.round((p.ty + r.ty) / 2));
    for (let i = 0; i < 400; i++) {
        if (i % 25 === 0) world.terraform(p.tx + (i % 5), p.ty, 'raise', PLAYER);
        world.step();
    }
    return world;
}

/** Save → JSON text → load, as a real save file would go. */
function roundTrip(world: World): World {
    return World.fromSnapshot(JSON.parse(JSON.stringify(world.snapshot())));
}

describe('world snapshots', () => {
    it('a restored world plays on exactly like the original', () => {
        const original = busyWorld();
        const restored = roundTrip(original);
        expect(restored.snapshot()).toEqual(original.snapshot());
        for (let i = 0; i < 1500; i++) {
            original.step();
            restored.step();
        }
        expect(restored.snapshot()).toEqual(original.snapshot());
        expect(original.walkers.length + original.buildings.length).toBeGreaterThan(0); // something was going on
    });

    it('keeps the random generator\'s place', () => {
        const world = busyWorld();
        const restored = roundTrip(world);
        for (let i = 0; i < 5; i++) expect(restored.random()).toBe(world.random());
    });

    it('keeps claims, swamps, beacons and mana', () => {
        const world = busyWorld();
        const restored = roundTrip(world);
        for (let ty = 0; ty < 40; ty++) {
            for (let tx = 0; tx < 40; tx++) {
                expect(restored.claimAt(tx, ty)).toBe(world.claimAt(tx, ty));
                expect(restored.isSwamp(tx, ty)).toBe(world.isSwamp(tx, ty));
            }
        }
        expect(restored.tribes.map((t) => [t.mana, t.beacon])).toEqual(world.tribes.map((t) => [t.mana, t.beacon]));
    });

    it('a restored script world matches too, when the script keeps no state of its own', () => {
        // Scripts restart on load, so a script that only reads the world behaves the same.
        const source = `
            god.on('tick', ({ tick }) => {
                if (tick % 30 !== 0) return;
                const [b] = god.myBuildings();
                if (!b) return;
                const [edit] = god.levellingCandidates(b, 6);
                if (edit) edit.action === 'raise' ? god.raise(edit.x, edit.y) : god.lower(edit.x, edit.y);
            });`;
        const controllers: Controller[] = [{ kind: 'human' }, { kind: 'script', source }];
        const original = busyWorld(controllers);
        startScripts(original, rx);
        for (let i = 0; i < 200; i++) original.step();
        const restored = roundTrip(original);
        startScripts(restored, rx);
        for (let i = 0; i < 800; i++) {
            original.step();
            restored.step();
        }
        expect(restored.snapshot()).toEqual(original.snapshot());
    });

    it('rejects heights that don\'t fit the map size', () => {
        expect(() => Heightmap.fromArray(4, 8, [1, 2, 3])).toThrow(RangeError);
    });
});

describe('SeededRandom', () => {
    it('gives the same numbers as mulberry32 and can resume from its state', () => {
        const a = new SeededRandom(99);
        const b = mulberry32(99);
        for (let i = 0; i < 10; i++) expect(a.next()).toBe(b());
        const resumed = new SeededRandom(0);
        resumed.state = a.state;
        for (let i = 0; i < 10; i++) expect(resumed.next()).toBe(b());
    });
});
