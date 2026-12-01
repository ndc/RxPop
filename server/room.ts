import type { World } from '../src/sim/world';
import type { TribeId } from '../src/sim/tribe';
import { isMapKind } from '../src/sim/mapKinds';
import { newGameWorld } from '../src/sim/newGame';
import { parseCommand } from '../src/sim/playerCommands';
import { worldHash } from '../src/sim/worldHash';
import {
    type ClientMessage, HASH_EVERY_TICKS, MAX_COMMANDS_PER_TICK, type OnlineGameSettings, type ServerMessage,
} from '../src/net/protocol';

/** One connected browser, as a room sees it. */
export interface Player {
    send(message: ServerMessage): void;
}

/** Smallest and largest island an online game may ask for. */
export const MIN_MAP_SIZE = 16;
export const MAX_MAP_SIZE = 192;

/** Valid settings from an untrusted `host` message, or null. */
export function parseSettings(value: unknown): OnlineGameSettings | null {
    if (typeof value !== 'object' || value === null) return null;
    const o = value as Record<string, unknown>;
    if (!isMapKind(o.mapKind)) return null;
    if (!Number.isInteger(o.mapSize) || (o.mapSize as number) < MIN_MAP_SIZE || (o.mapSize as number) > MAX_MAP_SIZE) return null;
    if (!Number.isInteger(o.seed) || (o.seed as number) < 0 || (o.seed as number) > 0xffffffff) return null;
    return { mapKind: o.mapKind, mapSize: o.mapSize as number, seed: o.seed as number };
}

/**
 * One online game for two players: the host (tribe 0) and whoever joins with
 * the room's code (tribe 1). It holds the real world. The game starts when the
 * second player arrives; from then on `tick()`, called ten times a second,
 * applies the players' commands and tells both players what happened (see
 * protocol.ts). No sockets here, so it can be tested directly.
 */
export class Room {
    private readonly players: Array<Player | null> = [null, null];
    /** Commands each tribe has queued for the coming tick. */
    private readonly queuedThisTick = [0, 0];
    private world: World | null = null;
    state: 'waiting' | 'playing' | 'over' = 'waiting';

    constructor(
        readonly code: string,
        readonly settings: OnlineGameSettings,
    ) {}

    /** Whether nobody is connected any more. */
    get empty(): boolean {
        return this.players.every((p) => p === null);
    }

    /** The tick the game has reached (0 before it starts). */
    get currentTick(): number {
        return this.world?.tick ?? 0;
    }

    /**
     * Seat a player: the first is the host (tribe 0), the second joins as
     * tribe 1 and starts the game. Returns their tribe, or null if the room is
     * full or its game has already begun.
     */
    join(player: Player): TribeId | null {
        if (this.state !== 'waiting') return null;
        const tribe = this.players.indexOf(null);
        if (tribe < 0) return null;
        this.players[tribe] = player;
        player.send({ t: 'room', code: this.code, tribe });
        if (this.players.every((p) => p !== null)) this.start();
        return tribe;
    }

    /** A message from the player of `tribe` (already parsed from JSON, otherwise untrusted). */
    receive(tribe: TribeId, message: ClientMessage | Record<string, unknown>): void {
        const player = this.players[tribe];
        const world = this.world;
        if (!player || !world || this.state !== 'playing') return;
        if (message.t === 'cmd') {
            const command = parseCommand(message.command);
            if (!command || this.queuedThisTick[tribe] >= MAX_COMMANDS_PER_TICK) return;
            this.queuedThisTick[tribe]++;
            world.queueCommand(tribe, command);
        } else if (message.t === 'resync') {
            player.send({ t: 'snapshot', snapshot: world.snapshot() });
        }
    }

    /** The player of `tribe` disconnected. During a game, that ends it. */
    leave(tribe: TribeId): void {
        if (!this.players[tribe]) return;
        this.players[tribe] = null;
        if (this.state === 'playing') {
            this.state = 'over';
            this.broadcast({ t: 'left', tribe });
        }
    }

    /** Run one tick of a game in progress and tell both players about it. */
    tick(): void {
        const world = this.world;
        if (!world || this.state !== 'playing') return;
        world.step();
        this.queuedThisTick.fill(0);
        const commands = world.appliedCommands.map(({ tribe, command }) => ({ tribe, command }));
        const hash = world.tick % HASH_EVERY_TICKS === 0 ? worldHash(world) : undefined;
        this.broadcast({ t: 'tick', tick: world.tick, commands, ...(hash !== undefined && { hash }) });
        if (world.outcome().over) this.state = 'over';
    }

    private start(): void {
        const { mapKind, mapSize, seed } = this.settings;
        this.world = newGameWorld(mapKind, mapSize, seed, [{ kind: 'human' }, { kind: 'human' }]).world;
        this.state = 'playing';
        this.broadcast({ t: 'start', settings: this.settings, snapshot: this.world.snapshot() });
    }

    private broadcast(message: ServerMessage): void {
        for (const player of this.players) player?.send(message);
    }
}
