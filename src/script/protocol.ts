import type { GameEvent } from '../sim/world';
import type { WorldSnapshot } from '../sim/snapshot';
import type { TribeId } from '../sim/tribe';
import type { GodOp } from './godApi';
import type { ScriptState } from './host';

/**
 * Messages between the game and a script's sandbox (a Web Worker running
 * sandbox.ts). Every request carries a snapshot of the real world at that
 * moment and gets exactly one reply with the same `id`.
 *
 * `run` names the phase of the tick it is for. Today there is one, `'god'`
 * (the end of the tick, after the simulation). Other phases, such as asking a
 * script for its walkers' plans before they move, are new phase names with
 * their own payloads and op kinds.
 */
export type ScriptPhase = 'god';

export type ToSandbox =
    | { type: 'start'; id: number; tribe: TribeId; source: string; snapshot: WorldSnapshot }
    | { type: 'run'; id: number; phase: ScriptPhase; snapshot: WorldSnapshot; events: GameEvent[] };

export interface FromSandbox {
    type: 'reply';
    id: number;
    /** Untrusted: checked by replayOps before anything is applied. */
    ops: GodOp[];
    state: ScriptState;
}

/** Sent once by a sandbox when it has loaded, before any reply. */
export const READY = 'ready';

/** The game's end of a sandbox: a Worker in the browser, an in-process fake in tests. */
export interface SandboxPort {
    postMessage(message: ToSandbox): void;
    onmessage: ((event: { data: unknown }) => void) | null;
    terminate(): void;
}

const STATES: readonly ScriptState[] = ['running', 'stopped', 'failed'];

/** Whether a message from a sandbox is a well-formed reply (its ops are checked later). */
export function isReply(data: unknown): data is FromSandbox {
    if (typeof data !== 'object' || data === null) return false;
    const m = data as Record<string, unknown>;
    return m.type === 'reply' && Number.isInteger(m.id) && Array.isArray(m.ops)
        && STATES.includes(m.state as ScriptState);
}
