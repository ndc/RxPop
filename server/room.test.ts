import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SeededRandom } from '../src/sim/heightmap';
import type { PlayerCommand } from '../src/sim/playerCommands';
import { worldHash } from '../src/sim/worldHash';
import { HASH_EVERY_TICKS, MAX_COMMANDS_PER_TICK, type ServerMessage } from '../src/net/protocol';
import { Room, parseSettings } from './room';

const SETTINGS = { mapKind: 'continent', mapSize: 32, seed: 42 } as const;

/**
 * A browser in an online game, without the screen: it keeps its own copy of
 * the world by replaying the server's tick messages, as the real client does.
 */
class FakeClient {
    readonly inbox: ServerMessage[] = [];
    world: World | null = null;
    tribe = -1;
    hashesChecked = 0;
    mismatches = 0;

    readonly player = {
        send: (message: ServerMessage) => {
            // Through JSON, as over the wire.
            const m = JSON.parse(JSON.stringify(message)) as ServerMessage;
            this.inbox.push(m);
            this.handle(m);
        },
    };

    private handle(m: ServerMessage): void {
        if (m.t === 'room') this.tribe = m.tribe;
        else if (m.t === 'start' || m.t === 'snapshot') this.world = World.fromSnapshot(m.snapshot);
        else if (m.t === 'tick') {
            const world = this.world!;
            expect(m.tick).toBe(world.tick + 1);
            for (const { tribe, command } of m.commands) world.queueCommand(tribe, command);
            world.step();
            if (m.hash !== undefined) {
                this.hashesChecked++;
                if (worldHash(world) !== m.hash) this.mismatches++;
            }
        }
    }
}

/** A random but valid-looking click on a map of `size` tiles. */
function randomCommand(random: () => number, size: number): PlayerCommand {
    const at = () => Math.floor(random() * size);
    const r = random();
    if (r < 0.45) return { kind: 'raise', x: at(), y: at() };
    if (r < 0.9) return { kind: 'lower', x: at(), y: at() };
    if (r < 0.97) return { kind: 'cast', power: random() < 0.5 ? 'beacon' : 'swamp', tx: at(), ty: at() };
    return { kind: 'command', name: 'go', tx: at(), ty: at() };
}

function startedRoom(): { room: Room; host: FakeClient; guest: FakeClient } {
    const room = new Room('ABCDE', SETTINGS);
    const host = new FakeClient();
    const guest = new FakeClient();
    expect(room.join(host.player)).toBe(0);
    expect(room.state).toBe('waiting');
    expect(room.join(guest.player)).toBe(1);
    return { room, host, guest };
}

describe('Room', () => {
    it('starts when the second player joins, with the same world for both', () => {
        const { room, host, guest } = startedRoom();
        expect(room.state).toBe('playing');
        expect(host.inbox.map((m) => m.t)).toEqual(['room', 'start']);
        expect(guest.inbox.map((m) => m.t)).toEqual(['room', 'start']);
        expect([host.tribe, guest.tribe]).toEqual([0, 1]);
        expect(worldHash(host.world!)).toBe(worldHash(guest.world!));
        expect(host.world!.walkers.length).toBeGreaterThan(0);
        expect(room.join(new FakeClient().player)).toBeNull(); // full
    });

    it('keeps both players in step with the server over 1000 ticks of random clicks', () => {
        const { room, host, guest } = startedRoom();
        const random = new SeededRandom(7);
        const r = () => random.next();
        for (let i = 0; i < 1000 && room.state === 'playing'; i++) {
            for (const client of [host, guest]) {
                const clicks = Math.floor(r() * 3);
                for (let c = 0; c < clicks; c++) room.receive(client.tribe, { t: 'cmd', command: randomCommand(r, SETTINGS.mapSize) });
            }
            room.tick();
        }
        expect(host.hashesChecked).toBeGreaterThanOrEqual(Math.floor(room.currentTick / HASH_EVERY_TICKS));
        expect(host.hashesChecked).toBeGreaterThan(5);
        expect(host.mismatches).toBe(0);
        expect(guest.mismatches).toBe(0);
        expect(worldHash(host.world!)).toBe(worldHash(guest.world!));
        // Commands really were applied, by both tribes.
        const applied = host.inbox.flatMap((m) => (m.t === 'tick' ? m.commands : []));
        expect(new Set(applied.map((c) => c.tribe))).toEqual(new Set([0, 1]));
    });

    it('applies each player\'s commands as theirs, and drops junk and floods', () => {
        const { room, host } = startedRoom();
        room.receive(1, { t: 'cmd', command: { kind: 'raise', x: 3, y: 3 } });
        room.receive(0, { t: 'cmd', command: { kind: 'explode', x: 3, y: 3 } });
        room.receive(0, { t: 'cmd', command: 'raise' });
        for (let i = 0; i < MAX_COMMANDS_PER_TICK + 5; i++) room.receive(0, { t: 'cmd', command: { kind: 'lower', x: 4, y: 4 } });
        room.tick();
        const tick = host.inbox.at(-1)!;
        expect(tick.t).toBe('tick');
        if (tick.t !== 'tick') return;
        expect(tick.commands[0]).toEqual({ tribe: 1, command: { kind: 'raise', x: 3, y: 3 } });
        expect(tick.commands.filter((c) => c.tribe === 0)).toHaveLength(MAX_COMMANDS_PER_TICK);
    });

    it('sends a fresh snapshot to a player who asks, who then carries on in step', () => {
        const { room, host, guest } = startedRoom();
        for (let i = 0; i < 15; i++) room.tick();
        guest.world!.tribes[0].mana += 100; // the guest's copy drifts
        room.receive(guest.tribe, { t: 'resync' });
        expect(guest.inbox.at(-1)!.t).toBe('snapshot');
        expect(host.inbox.at(-1)!.t).toBe('tick'); // only the one who asked
        for (let i = 0; i < 2 * HASH_EVERY_TICKS; i++) room.tick();
        expect(guest.mismatches).toBe(0);
        expect(worldHash(guest.world!)).toBe(worldHash(host.world!));
    });

    it('ends the game when a player leaves, telling the other', () => {
        const { room, host } = startedRoom();
        room.tick();
        room.leave(1);
        expect(room.state).toBe('over');
        expect(host.inbox.at(-1)).toEqual({ t: 'left', tribe: 1 });
        const ticks = host.inbox.length;
        room.tick();
        expect(host.inbox.length).toBe(ticks); // no more ticks
        room.leave(0);
        expect(room.empty).toBe(true);
    });
});

describe('parseSettings', () => {
    it('accepts sensible settings and rejects the rest', () => {
        expect(parseSettings(SETTINGS)).toEqual(SETTINGS);
        expect(parseSettings({ ...SETTINGS, mapKind: 'moon' })).toBeNull();
        expect(parseSettings({ ...SETTINGS, mapSize: 4096 })).toBeNull();
        expect(parseSettings({ ...SETTINGS, mapSize: 32.5 })).toBeNull();
        expect(parseSettings({ ...SETTINGS, seed: -1 })).toBeNull();
        expect(parseSettings(null)).toBeNull();
    });
});
