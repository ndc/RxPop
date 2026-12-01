import { describe, expect, it } from 'vitest';
import { World } from '../sim/world';
import { worldHash } from '../sim/worldHash';
import { Room } from '../../server/room';
import type { ClientMessage, ServerMessage } from './protocol';
import { HASH_EVERY_TICKS } from './protocol';
import { OnlineSession, type SessionEnd, type SessionSocket, gameServerSetting, serverUrl } from './session';

const SETTINGS = { mapKind: 'continent', mapSize: 32, seed: 11 } as const;

/** A socket wired straight to a Room, as if through the real server, JSON and all. */
class LoopbackSocket implements SessionSocket {
    readyState = 1;
    onopen: SessionSocket['onopen'] = null;
    onmessage: SessionSocket['onmessage'] = null;
    onclose: SessionSocket['onclose'] = null;
    onerror: SessionSocket['onerror'] = null;
    tribe = -1;

    constructor(private readonly room: Room) {}

    send(data: string): void {
        const message = JSON.parse(data) as ClientMessage;
        if (message.t === 'host' || message.t === 'join') {
            this.tribe = this.room.join({ send: (m: ServerMessage) => this.onmessage?.({ data: JSON.stringify(m) }) })!;
        } else {
            this.room.receive(this.tribe, message);
        }
    }

    close(): void {
        this.readyState = 3;
        this.room.leave(this.tribe);
        this.onclose?.({});
    }
}

function onlineGame() {
    const room = new Room('ABCDE', SETTINGS);
    const sockets = [new LoopbackSocket(room), new LoopbackSocket(room)];
    const sessions = sockets.map((s) => new OnlineSession(s));
    sessions[0].host(SETTINGS);
    sessions[1].join('abcde');
    const worlds = sessions.map((s) => World.fromSnapshot(s.started!.snapshot));
    return { room, sessions, worlds };
}

describe('OnlineSession', () => {
    it('hosts and joins a room, and both get the starting world', () => {
        const { sessions, worlds } = onlineGame();
        expect(sessions.map((s) => [s.code, s.tribe])).toEqual([['ABCDE', 0], ['ABCDE', 1]]);
        expect(worldHash(worlds[0])).toBe(worldHash(worlds[1]));
    });

    it('runs nothing until a tick arrives, then exactly the server\'s ticks', () => {
        const { room, sessions, worlds } = onlineGame();
        sessions[0].sendCommand({ kind: 'raise', x: 10, y: 10 });
        expect(sessions[0].advance(worlds[0])).toBe(0); // nothing yet: clicks wait for the server
        expect(worlds[0].appliedCommands).toEqual([]);
        room.tick();
        expect(sessions[0].advance(worlds[0])).toBe(1);
        expect(sessions[1].advance(worlds[1])).toBe(1);
        expect(worlds[1].appliedCommands.map((a) => [a.tribe, a.command.kind])).toEqual([[0, 'raise']]);
        expect(worldHash(worlds[0])).toBe(worldHash(worlds[1]));
    });

    it('catches up at once when ticks pile up', () => {
        const { room, sessions, worlds } = onlineGame();
        for (let i = 0; i < 30; i++) room.tick();
        expect(sessions[0].advance(worlds[0])).toBe(29); // all but one, so the next frame has one to run
        expect(sessions[0].advance(worlds[0])).toBe(1);
        expect(worlds[0].tick).toBe(room.currentTick);
    });

    it('notices a drifted copy from the hash and resyncs', () => {
        const { room, sessions, worlds } = onlineGame();
        worlds[1].tribes[0].mana += 50; // something went wrong on the guest's side
        for (let i = 0; i < HASH_EVERY_TICKS; i++) {
            room.tick();
            sessions.forEach((s, k) => s.advance(worlds[k]));
        }
        expect(sessions[1].resyncs).toBe(1);
        expect(sessions[0].resyncs).toBe(0);
        for (let i = 0; i < HASH_EVERY_TICKS; i++) {
            room.tick();
            sessions.forEach((s, k) => s.advance(worlds[k]));
        }
        expect(sessions[1].resyncs).toBe(1); // fixed for good
        expect(worldHash(worlds[1])).toBe(worldHash(worlds[0]));
    });

    it('ends when the other player leaves', () => {
        const { room, sessions } = onlineGame();
        const ends: SessionEnd[] = [];
        sessions[0].listener = { end: (why) => ends.push(why) };
        room.tick();
        sessions[1].close();
        expect(ends).toEqual([{ kind: 'left', tribe: 1 }]);
        expect(sessions[0].ended).toEqual({ kind: 'left', tribe: 1 });
    });
});

describe('serverUrl', () => {
    it('is the ws path next to the page, secure when the page is', () => {
        expect(serverUrl('http://localhost:5173/')).toBe('ws://localhost:5173/ws');
        expect(serverUrl('https://example.com/games/rxpop/index.html?x=1#y')).toBe('wss://example.com/games/rxpop/ws');
    });

    it('goes wherever the site configured, on any host', () => {
        const page = 'https://games.example.com/rxpop/';
        expect(serverUrl(page, 'wss://play.example.net:9000/ws')).toBe('wss://play.example.net:9000/ws');
        expect(serverUrl(page, 'https://play.example.net/rxpop')).toBe('wss://play.example.net/rxpop');
        expect(serverUrl('http://localhost:5173/', 'http://127.0.0.1:8787/ws')).toBe('ws://127.0.0.1:8787/ws');
        expect(serverUrl(page, '/game-server')).toBe('wss://games.example.com/game-server');
        expect(serverUrl(page, '  ')).toBe('wss://games.example.com/rxpop/ws'); // blank: the default
        expect(() => serverUrl(page, 'ftp://play.example.net/')).toThrow(/ws:\/\//);
    });
});

describe('gameServerSetting', () => {
    const page = (content: string | null) => ({
        querySelector: () => (content === null ? null : { content }),
    }) as unknown as Pick<Document, 'querySelector'>;

    it('prefers the page\'s meta tag, then the build setting, else none', () => {
        expect(gameServerSetting(page('wss://a/ws'), 'wss://b/ws')).toBe('wss://a/ws');
        expect(gameServerSetting(page(''), 'wss://b/ws')).toBe('wss://b/ws');
        expect(gameServerSetting(page(null), undefined)).toBeNull();
        expect(gameServerSetting(page(' '), ' ')).toBeNull();
    });
});
