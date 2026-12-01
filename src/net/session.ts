import type { World } from '../sim/world';
import type { TribeId } from '../sim/tribe';
import type { PlayerCommand } from '../sim/playerCommands';
import type { WorldSnapshot } from '../sim/snapshot';
import { worldHash } from '../sim/worldHash';
import type { ClientMessage, OnlineGameSettings, ServerMessage } from './protocol';

/** The part of a browser WebSocket a session uses (a fake in tests). */
export interface SessionSocket {
    readonly readyState: number;
    send(data: string): void;
    close(): void;
    onopen: ((event: unknown) => void) | null;
    onmessage: ((event: { data: unknown }) => void) | null;
    onclose: ((event: unknown) => void) | null;
    onerror: ((event: unknown) => void) | null;
}

/** WebSocket.OPEN, spelled out so tests need no WebSocket. */
const OPEN = 1;
/** Ticks waiting beyond this mean we have fallen behind the server: run the extra ones at once. */
const MAX_BUFFERED_TICKS = 3;
/** Most ticks run in one go while catching up, so one frame never takes too long. */
const MAX_CATCH_UP_TICKS = 50;

/** Why an online game ended early. */
export type SessionEnd =
    | { kind: 'left'; tribe: TribeId }
    | { kind: 'error'; reason: string }
    | { kind: 'closed' };

/** Called as an online session moves along; all optional. */
export interface SessionListener {
    /** You have a room (share `code`), playing `tribe`; waiting for the other player. */
    room?(code: string, tribe: TribeId): void;
    /** Both players are here: build the game from `snapshot` (see OnlineSession.started). */
    start?(settings: OnlineGameSettings, snapshot: WorldSnapshot): void;
    /** The game can't go on. Called once. */
    end?(why: SessionEnd): void;
}

/**
 * The browser's side of an online game (see protocol.ts). It opens the
 * connection, hosts or joins a room, sends your clicks to the server, and
 * keeps every tick the server sends until the game runs it with `advance`.
 * Your clicks are never applied locally: they come back from the server in a
 * tick, in the same order for both players, so both copies of the world agree.
 */
export class OnlineSession {
    /** Your tribe, once in a room. */
    tribe: TribeId | null = null;
    /** The room's code, once in a room. */
    code: string | null = null;
    /** The game's settings and starting world, once both players are here. */
    started: { settings: OnlineGameSettings; snapshot: WorldSnapshot } | null = null;
    /** Why the session ended, or null while it is going. */
    ended: SessionEnd | null = null;
    /** How many times this copy of the world drifted from the server's and was resynced. */
    resyncs = 0;
    listener: SessionListener = {};

    /** Ticks and snapshots from the server, in the order they came, not yet run. */
    private readonly inbox: Array<Extract<ServerMessage, { t: 'tick' | 'snapshot' }>> = [];
    /** Asked for a snapshot and still waiting for it. */
    private resyncing = false;
    /** Messages to send once the connection is open. */
    private readonly outbox: string[] = [];

    constructor(private readonly socket: SessionSocket) {
        socket.onopen = () => {
            for (const data of this.outbox.splice(0)) socket.send(data);
        };
        socket.onmessage = (event) => this.receive(event.data);
        socket.onclose = () => this.finish({ kind: 'closed' });
        socket.onerror = () => this.finish({ kind: 'closed' });
    }

    /** A session talking to the game server at `url` (see serverUrl). */
    static connect(url: string): OnlineSession {
        return new OnlineSession(new WebSocket(url) as unknown as SessionSocket);
    }

    /** Open a new room for a game with these settings; you play tribe 0. */
    host(settings: OnlineGameSettings): void {
        this.send({ t: 'host', settings });
    }

    /** Join the room with this code; you play tribe 1. */
    join(code: string): void {
        this.send({ t: 'join', code });
    }

    /** Send a click to the server, to be applied for everyone at its next tick. */
    sendCommand(command: PlayerCommand): void {
        if (!this.ended) this.send({ t: 'cmd', command });
    }

    /** Ticks received but not yet run. */
    get buffered(): number {
        return this.inbox.length;
    }

    /**
     * Run the server's next tick on `world` (your copy). If ticks have piled up
     * (a slow frame, or a hidden tab), runs several to catch up. Returns how
     * many ticks ran: 0 means none has arrived yet, and the game should wait.
     */
    advance(world: World): number {
        // Behind: run all but one, leaving the next frame a tick to run.
        const due = this.inbox.length > MAX_BUFFERED_TICKS ? this.inbox.length - 1 : 1;
        let budget = Math.min(due, MAX_CATCH_UP_TICKS);
        let ran = 0;
        while (budget > 0 && this.inbox.length > 0) {
            const message = this.inbox.shift()!;
            if (message.t === 'snapshot') {
                world.restore(message.snapshot);
                this.resyncing = false;
                continue;
            }
            if (message.tick <= world.tick) continue; // already covered by a snapshot
            if (message.tick !== world.tick + 1) {
                this.requestResync(); // a tick went missing: can't carry on from here
                continue;
            }
            for (const { tribe, command } of message.commands) world.queueCommand(tribe, command);
            world.step();
            ran++;
            budget--;
            if (message.hash !== undefined && !this.resyncing && worldHash(world) !== message.hash) this.requestResync();
        }
        return ran;
    }

    /** Leave the game and close the connection. */
    close(): void {
        this.finish({ kind: 'closed' });
        this.socket.close();
    }

    private requestResync(): void {
        if (this.resyncing) return;
        this.resyncing = true;
        this.resyncs++;
        console.warn('online game: this copy of the world drifted from the server\'s; resyncing');
        this.send({ t: 'resync' });
    }

    private send(message: ClientMessage): void {
        const data = JSON.stringify(message);
        if (this.socket.readyState === OPEN) this.socket.send(data);
        else this.outbox.push(data);
    }

    private receive(data: unknown): void {
        let message: ServerMessage;
        try {
            message = JSON.parse(String(data)) as ServerMessage;
        } catch {
            return;
        }
        switch (message.t) {
            case 'room':
                this.code = message.code;
                this.tribe = message.tribe;
                this.listener.room?.(message.code, message.tribe);
                break;
            case 'start':
                this.started = { settings: message.settings, snapshot: message.snapshot };
                this.listener.start?.(message.settings, message.snapshot);
                break;
            case 'tick':
            case 'snapshot':
                this.inbox.push(message);
                break;
            case 'left':
                this.finish({ kind: 'left', tribe: message.tribe });
                break;
            case 'error':
                this.finish({ kind: 'error', reason: message.reason });
                break;
        }
    }

    private finish(why: SessionEnd): void {
        if (this.ended) return;
        this.ended = why;
        this.listener.end?.(why);
    }
}

/**
 * The game server's address for a page at `pageUrl`.
 *
 * `configured` is where the site says the server is (see gameServerSetting):
 * a full address on another host, such as wss://play.example.com/ws (http://
 * and https:// work too), or a path on the page's own host. With nothing
 * configured, it is the `ws` path next to the page. Either way it uses wss://
 * when the address is https://.
 */
export function serverUrl(pageUrl: string, configured?: string | null): string {
    const url = new URL(configured?.trim() || 'ws', pageUrl);
    if (url.protocol === 'https:') url.protocol = 'wss:';
    else if (url.protocol === 'http:') url.protocol = 'ws:';
    else if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
        throw new Error(`the game server address must be ws://, wss://, http:// or https://, not ${url.protocol}`);
    }
    url.hash = '';
    return url.toString();
}

/**
 * Where this site says the game server is, or null for the default (see serverUrl):
 * - the page's `<meta name="rxpop-server" content="...">`, which you can edit
 *   in the built index.html without rebuilding, or else
 * - VITE_GAME_SERVER, set when the game is built.
 */
export function gameServerSetting(doc: Pick<Document, 'querySelector'>, built: string | undefined): string | null {
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="rxpop-server"]')?.content.trim();
    return meta || built?.trim() || null;
}
