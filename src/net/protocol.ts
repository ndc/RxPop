import type { WorldSnapshot } from '../sim/snapshot';
import type { TribeId } from '../sim/tribe';
import type { MapKind } from '../sim/mapKinds';
import type { PlayerCommand, TribeCommand } from '../sim/playerCommands';

/**
 * Messages of an online game, sent as JSON over a WebSocket.
 *
 * The server runs the real world. Each tick it applies the commands players
 * sent since the last one, steps the world, and tells everyone which commands
 * it applied. Every browser keeps its own copy of the world and replays the
 * same commands on the same tick, so it stays in step while only a few bytes
 * travel. Now and then the server adds a hash of its world; a browser whose
 * copy disagrees asks for a fresh snapshot.
 */

/** Settings for a new online game, chosen by its host. */
export interface OnlineGameSettings {
    mapKind: MapKind;
    mapSize: number;
    seed: number;
}

/** From a browser to the server. */
export type ClientMessage =
    /** Open a new room; you will play tribe 0. */
    | { t: 'host'; settings: OnlineGameSettings }
    /** Join the room with this code; you will play tribe 1. */
    | { t: 'join'; code: string }
    /** Something you clicked, for the next tick. */
    | { t: 'cmd'; command: PlayerCommand }
    /** My copy of the world went wrong: please send the real one. */
    | { t: 'resync' };

/** From the server to a browser. */
export type ServerMessage =
    /** You are in room `code`, playing `tribe`. Wait for `start`. */
    | { t: 'room'; code: string; tribe: TribeId }
    /** Both players are here: the world at tick 0. Ticks follow. */
    | { t: 'start'; settings: OnlineGameSettings; snapshot: WorldSnapshot }
    /**
     * Tick `tick` ran with these commands applied first, in this order. Apply
     * them with World.queueCommand and step. `hash`, when present, is
     * worldHash of the server's world after the tick.
     */
    | { t: 'tick'; tick: number; commands: TribeCommand[]; hash?: number }
    /** The real world after tick `snapshot.tick`: replace your copy with it. Later ticks follow. */
    | { t: 'snapshot'; snapshot: WorldSnapshot }
    /** The other player left; the game is over. */
    | { t: 'left'; tribe: TribeId }
    /** Something went wrong (e.g. no such room); the server closes the connection after it. */
    | { t: 'error'; reason: string };

/** Ticks between hashes in tick messages (2 seconds). */
export const HASH_EVERY_TICKS = 20;
/** Commands one player may have applied per tick; any more are dropped. */
export const MAX_COMMANDS_PER_TICK = 8;
/** Largest message a browser may send, in bytes. */
export const MAX_CLIENT_MESSAGE_BYTES = 2048;
/** Room codes: this many letters from ROOM_CODE_LETTERS. */
export const ROOM_CODE_LENGTH = 5;
/** Letters that can't be mistaken for each other when read aloud or typed. */
export const ROOM_CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
/** The URL path the WebSocket server listens on (nginx passes it through). */
export const WS_PATH = '/ws';

/** A room code as typed by a player, cleaned up (upper case, no spaces), or null if it can't be one. */
export function normaliseRoomCode(text: string): string | null {
    const code = text.replace(/\s+/g, '').toUpperCase();
    if (code.length !== ROOM_CODE_LENGTH) return null;
    for (const c of code) if (!ROOM_CODE_LETTERS.includes(c)) return null;
    return code;
}
