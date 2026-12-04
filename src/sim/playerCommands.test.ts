import { describe, expect, it } from 'vitest';
import { Heightmap } from './heightmap';
import { World } from './world';
import { PLAYER, RIVAL } from './tribe';
import { type PlayerCommand, parseCommand } from './playerCommands';
import { POWER_COSTS } from './powers';

/** A flat island of height 1 inside a ring of sea, with two human gods. */
function world(seed = 1): World {
    const map = new Heightmap(16);
    for (let y = 1; y <= 15; y++) for (let x = 1; x <= 15; x++) map.raise(x, y);
    return new World(map, seed, [{ kind: 'human' }, { kind: 'human' }]);
}

describe('World.queueCommand', () => {
    it('applies nothing until the next tick, then everything in the order queued', () => {
        const w = world();
        w.queueCommand(PLAYER, { kind: 'raise', x: 8, y: 8 });
        w.queueCommand(RIVAL, { kind: 'lower', x: 8, y: 8 });
        expect(w.heightmap.get(8, 8)).toBe(1);
        expect(w.events).toEqual([]);
        w.step();
        expect(w.heightmap.get(8, 8)).toBe(1); // raised, then lowered back
        expect(w.appliedCommands.map((a) => [a.tribe, a.command.kind, a.ok])).toEqual([
            [PLAYER, 'raise', true], [RIVAL, 'lower', true],
        ]);
        expect(w.events.filter((e) => e.kind === 'terraform')).toHaveLength(2);
        w.step();
        expect(w.appliedCommands).toEqual([]); // each command applies once
    });

    it('gives the same world as making the same changes directly before the tick', () => {
        const commands: PlayerCommand[] = [
            { kind: 'raise', x: 5, y: 5 },
            { kind: 'cast', power: 'earthquake', tx: 9, ty: 9 },
            { kind: 'command', name: 'go', tx: 3, ty: 3 },
        ];
        const queued = world(7);
        const direct = world(7);
        for (const c of commands) queued.queueCommand(PLAYER, c);
        direct.terraform(5, 5, 'raise', PLAYER);
        direct.castPower(PLAYER, 'earthquake', 9, 9);
        direct.issueCommand(PLAYER, 'go', 3, 3);
        queued.step();
        direct.step();
        const { pendingGodEvents: _a, ...q } = queued.snapshot();
        const { pendingGodEvents: _b, ...d } = direct.snapshot();
        expect(q).toEqual(d);
    });

    it('reports refusals: not enough mana, or a bad target', () => {
        const w = world();
        w.tribes[PLAYER].mana = POWER_COSTS.flood - 1;
        w.queueCommand(PLAYER, { kind: 'cast', power: 'flood', tx: 8, ty: 8 });
        w.queueCommand(PLAYER, { kind: 'raise', x: 99, y: 0 });
        w.queueCommand(PLAYER, { kind: 'command', name: 'x', tx: -1, ty: 0 });
        w.step();
        expect(w.appliedCommands.map((a) => [a.ok, a.reason])).toEqual([[false, 'mana'], [false, 'target'], [false, 'target']]);
    });

    it('takes a beacon down for free, refusing when there is none', () => {
        const w = world();
        w.castPower(PLAYER, 'beacon', 8, 8);
        w.queueCommand(PLAYER, { kind: 'removeBeacon' });
        w.queueCommand(PLAYER, { kind: 'removeBeacon' });
        w.step();
        expect(w.tribes[PLAYER].beacon).toBeNull();
        expect(w.appliedCommands.map((a) => [a.ok, a.cost, a.reason])).toEqual([[true, 0, undefined], [false, 0, 'target']]);
    });

    it('refuses an unknown tribe', () => {
        expect(() => world().queueCommand(5, { kind: 'raise', x: 1, y: 1 })).toThrow(RangeError);
    });
});

describe('parseCommand', () => {
    it('keeps valid commands, with only their own fields', () => {
        expect(parseCommand({ kind: 'raise', x: 1, y: 2, extra: true })).toEqual({ kind: 'raise', x: 1, y: 2 });
        expect(parseCommand({ kind: 'cast', power: 'swamp', tx: 3, ty: 4 })).toEqual({ kind: 'cast', power: 'swamp', tx: 3, ty: 4 });
        expect(parseCommand({ kind: 'command', name: 'go', tx: 0, ty: 0 })).toEqual({ kind: 'command', name: 'go', tx: 0, ty: 0 });
        expect(parseCommand({ kind: 'removeBeacon', tx: 1 })).toEqual({ kind: 'removeBeacon' });
    });

    it('rejects anything malformed', () => {
        for (const bad of [null, 3, 'raise', {}, { kind: 'raise', x: 1.5, y: 0 }, { kind: 'raise', x: '1', y: 0 },
            { kind: 'cast', power: 'toString', tx: 0, ty: 0 }, { kind: 'cast', power: 'swamp', tx: 0 },
            { kind: 'command', name: 5, tx: 0, ty: 0 }, { kind: 'order', walker: 1, tx: 0, ty: 0 }]) {
            expect(parseCommand(bad)).toBeNull();
        }
    });
});
