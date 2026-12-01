import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import {
    type ClientMessage, MAX_CLIENT_MESSAGE_BYTES, ROOM_CODE_LENGTH, ROOM_CODE_LETTERS, type ServerMessage, WS_PATH,
    normaliseRoomCode,
} from '../src/net/protocol';
import type { TribeId } from '../src/sim/tribe';
import { Room, parseSettings } from './room';
import { originChecker } from './origins';

/**
 * The online game server: a WebSocket endpoint at WS_PATH that hosts rooms of
 * two players and runs each room's game at 10 ticks per second. It listens on
 * HOST:PORT (default 127.0.0.1:8787); nginx serves the game's files and passes
 * WS_PATH through to it (see deploy/).
 */

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
/** Pages allowed to connect (see originChecker); unset allows any. */
const isAllowedOrigin = originChecker(process.env.ALLOWED_ORIGINS);
/** Seconds per tick, as in the browser (gameLoop.ts). */
const TICK_MS = 100;
/** Most ticks run at once to catch up after the process stalled. */
const MAX_CATCH_UP_TICKS = 5;
/** Rooms open at once; more hosts are turned away. */
const MAX_ROOMS = 200;
/** A room waiting this long for its second player is closed. */
const WAITING_ROOM_MS = 15 * 60_000;
/** Connections are pinged this often, and dropped if the last ping went unanswered. */
const HEARTBEAT_MS = 30_000;

interface Seat {
    room: Room;
    tribe: TribeId;
}

const rooms = new Map<string, { room: Room; opened: number }>();

function newRoomCode(): string {
    for (;;) {
        let code = '';
        for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_LETTERS[randomInt(ROOM_CODE_LETTERS.length)];
        if (!rooms.has(code)) return code;
    }
}

function send(socket: WebSocket, message: ServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function refuse(socket: WebSocket, reason: string): void {
    send(socket, { t: 'error', reason });
    socket.close(1008, reason);
}

const http = createServer((request, response) => {
    // A plain request (not a WebSocket upgrade): a health check for the operator.
    const body = JSON.stringify({ ok: true, rooms: rooms.size });
    response.writeHead(request.url === '/health' || request.url === `${WS_PATH}/health` ? 200 : 404, {
        'content-type': 'application/json',
    });
    response.end(body);
});

const wss = new WebSocketServer({
    server: http,
    path: WS_PATH,
    maxPayload: MAX_CLIENT_MESSAGE_BYTES,
    // Browsers say which page is connecting; turn away pages that aren't the game's.
    verifyClient: ({ origin }: { origin?: string }) => isAllowedOrigin(origin),
});
const alive = new WeakSet<WebSocket>();

wss.on('connection', (socket) => {
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    let seat: Seat | null = null;

    socket.on('message', (data, isBinary) => {
        if (isBinary) return refuse(socket, 'text messages only');
        let message: ClientMessage | Record<string, unknown>;
        try {
            message = JSON.parse(String(data)) as ClientMessage;
            if (typeof message !== 'object' || message === null) throw new Error('not an object');
        } catch {
            return refuse(socket, 'bad message');
        }

        if (seat) {
            seat.room.receive(seat.tribe, message);
            return;
        }
        // The first message picks a room: host a new one, or join one by its code.
        const player = { send: (m: ServerMessage) => send(socket, m) };
        if (message.t === 'host') {
            const settings = parseSettings(message.settings);
            if (!settings) return refuse(socket, 'bad game settings');
            if (rooms.size >= MAX_ROOMS) return refuse(socket, 'the server is full, try again later');
            const room = new Room(newRoomCode(), settings);
            rooms.set(room.code, { room, opened: Date.now() });
            seat = { room, tribe: room.join(player)! };
        } else if (message.t === 'join') {
            const code = typeof message.code === 'string' ? normaliseRoomCode(message.code) : null;
            const room = code ? rooms.get(code)?.room : undefined;
            if (!room) return refuse(socket, 'no game with that code');
            const tribe = room.join(player);
            if (tribe === null) return refuse(socket, 'that game has already started');
            seat = { room, tribe };
        } else {
            refuse(socket, 'host or join a game first');
        }
    });

    socket.on('close', () => {
        if (!seat) return;
        seat.room.leave(seat.tribe);
        if (seat.room.empty) rooms.delete(seat.room.code);
    });
    socket.on('error', () => socket.terminate());
});

// Every room's game advances together, ten ticks a second, catching up a few
// ticks if the process was held up (a long garbage collection, say).
let nextTick = performance.now() + TICK_MS;
setInterval(() => {
    const now = performance.now();
    let ticks = 0;
    while (now >= nextTick && ticks < MAX_CATCH_UP_TICKS) {
        for (const { room } of rooms.values()) room.tick();
        nextTick += TICK_MS;
        ticks++;
    }
    if (now >= nextTick) nextTick = now + TICK_MS; // too far behind: drop the rest
}, TICK_MS / 4);

// Drop dead connections, and rooms nobody joined in time.
setInterval(() => {
    for (const socket of wss.clients) {
        if (!alive.has(socket)) {
            socket.terminate();
            continue;
        }
        alive.delete(socket);
        socket.ping();
    }
    const now = Date.now();
    for (const [code, { room, opened }] of rooms) {
        if (room.state === 'waiting' && now - opened > WAITING_ROOM_MS) {
            rooms.delete(code);
        }
    }
}, HEARTBEAT_MS);

http.listen(PORT, HOST, () => {
    const origins = process.env.ALLOWED_ORIGINS?.trim() ? `pages from ${process.env.ALLOWED_ORIGINS}` : 'pages from any site';
    console.log(`RxPop game server on ws://${HOST}:${PORT}${WS_PATH}, for ${origins}`);
});
