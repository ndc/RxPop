import { describe, expect, it } from 'vitest';
import { generateMap } from './mapgen';
import { World } from './world';
import { PLAYER, RIVAL } from './tribe';
import { worldHash } from './worldHash';

function game(seed: number): World {
    const world = new World(generateMap('continent', 32, seed), seed, [{ kind: 'human' }, { kind: 'human' }]);
    world.spawnWalkers(8, PLAYER);
    world.spawnWalkers(8, RIVAL);
    return world;
}

describe('worldHash', () => {
    it('is the same for two games played the same way', () => {
        const a = game(3);
        const b = game(3);
        for (let i = 0; i < 200; i++) {
            if (i === 50) for (const w of [a, b]) w.queueCommand(PLAYER, { kind: 'raise', x: 10, y: 10 });
            a.step();
            b.step();
        }
        expect(worldHash(a)).toBe(worldHash(b));
    });

    it('changes when anything in the world differs', () => {
        const a = game(3);
        const b = game(3);
        expect(worldHash(a)).toBe(worldHash(b));
        b.tribes[RIVAL].mana += 0.5;
        expect(worldHash(a)).not.toBe(worldHash(b));
        const c = game(3);
        c.walkers[0].x += 1e-9;
        expect(worldHash(a)).not.toBe(worldHash(c));
    });

    it('survives a snapshot round trip through JSON', () => {
        const a = game(9);
        for (let i = 0; i < 120; i++) a.step();
        const copy = World.fromSnapshot(JSON.parse(JSON.stringify(a.snapshot())));
        expect(worldHash(copy)).toBe(worldHash(a));
        for (let i = 0; i < 120; i++) {
            a.step();
            copy.step();
        }
        expect(worldHash(copy)).toBe(worldHash(a));
    });
});
