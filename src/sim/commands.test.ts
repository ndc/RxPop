import { describe, expect, it } from 'vitest';
import { Heightmap } from './heightmap';
import { MAX_COMMAND_NAME, World } from './world';
import { PLAYER, RIVAL } from './tribe';

const world = () => new World(new Heightmap(16), 1, [{ kind: 'human' }, { kind: 'human' }]);

describe('World.issueCommand', () => {
    it('records a command for the next tick, heard only by that tribe\'s god', () => {
        const w = world();
        const mine: unknown[] = [];
        const theirs: unknown[] = [];
        w.god(PLAYER).on('command', (c) => mine.push(c));
        w.god(RIVAL).on('command', (c) => theirs.push(c));
        expect(w.issueCommand(PLAYER, 'click', 3, 4)).toBe(true);
        expect(mine).toEqual([]); // not before the tick
        w.step();
        expect(mine).toEqual([{ name: 'click', tx: 3, ty: 4 }]);
        expect(theirs).toEqual([]);
        w.step();
        expect(mine).toHaveLength(1); // heard once
    });

    it('refuses tiles off the map, and keeps names short', () => {
        const w = world();
        expect(w.issueCommand(PLAYER, 'x', -1, 0)).toBe(false);
        expect(w.issueCommand(PLAYER, 'x', 16, 0)).toBe(false);
        expect(w.issueCommand(PLAYER, 'x', 1.5, 0)).toBe(false);
        expect(w.events).toEqual([]);
        w.issueCommand(PLAYER, 'n'.repeat(100), 0, 0);
        expect(w.events[0]).toMatchObject({ kind: 'command', name: 'n'.repeat(MAX_COMMAND_NAME) });
        expect(() => w.issueCommand(7, 'x', 0, 0)).toThrow(RangeError);
    });

    it('is kept in a save until the god has heard it', () => {
        const w = world();
        w.issueCommand(PLAYER, 'key', 2, 2);
        const restored = World.fromSnapshot(JSON.parse(JSON.stringify(w.snapshot())));
        const heard: unknown[] = [];
        restored.god(PLAYER).on('command', (c) => heard.push(c));
        restored.step();
        expect(heard).toEqual([{ name: 'key', tx: 2, ty: 2 }]);
    });
});
