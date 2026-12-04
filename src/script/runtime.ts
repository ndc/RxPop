import { World } from '../sim/world';
import type { GameEvent } from '../sim/world';
import type { WorldSnapshot } from '../sim/snapshot';
import type { TribeId } from '../sim/tribe';
import { POWER_COSTS, type PowerKind } from '../sim/powers';
import { GodApi, type GodOp, policySettings } from './godApi';
import { type ScriptFunction, ScriptHost, type ScriptState, compileScript } from './host';

/** Log lines kept from one reply; a god keeps only its last 200 anyway. */
export const MAX_LOG_OPS = 200;
/** Longest log line kept. */
export const MAX_LOG_LINE = 1000;
/** Most `god.random()` draws replayed from one reply; more is surely a runaway script. */
export const MAX_RANDOM_DRAWS = 100_000;

/** What a script did in one call: its ops in order, and its state afterwards. */
export interface ScriptReply {
    ops: GodOp[];
    state: ScriptState;
}

/**
 * Runs one tribe's script against replicas of the world, never the real one.
 * This is the part of a sandbox that runs inside it (a Web Worker in the game;
 * in-process in tests).
 *
 * Each call gets a snapshot of the real world at that moment. The script's god
 * plays in a world rebuilt from it, and everything it does is recorded as
 * GodOps. The caller replays the ops on the real world with `replayOps`; as
 * the replica was an exact copy, the real world ends up exactly as if the
 * script had played in it directly. The script's own variables and handlers
 * live on here between calls.
 */
export class ScriptRuntime {
    private api: GodApi | null = null;
    private host: ScriptHost | null = null;

    constructor(
        readonly tribe: TribeId,
        private readonly source: string,
        private readonly rx: unknown,
        private readonly compile: (source: string) => ScriptFunction = compileScript,
    ) {}

    get state(): ScriptState {
        return this.host?.state ?? 'stopped';
    }

    /** Run the script's top level (restarting it if it was running). */
    start(snapshot: WorldSnapshot): ScriptReply {
        this.host?.stop();
        this.api = new GodApi(World.fromSnapshot(snapshot), this.tribe);
        this.host = new ScriptHost(this.api, this.source, this.rx, this.compile);
        const host = this.host;
        return this.record(() => host.start());
    }

    /** Deliver a tick's god events (see World.stepSimulation) to the script's handlers. */
    tick(snapshot: WorldSnapshot, events: readonly GameEvent[]): ScriptReply {
        const { api, host } = this;
        if (!api || !host || host.state !== 'running') return { ops: [], state: this.state };
        api.attach(World.fromSnapshot(snapshot));
        return this.record(() => api.dispatch(events));
    }

    /** Stop the script: all of its handlers are removed. */
    stop(): ScriptReply {
        const host = this.host;
        if (!host) return { ops: [], state: 'stopped' };
        return this.record(() => host.stop());
    }

    private record(run: () => void): ScriptReply {
        const api = this.api!;
        const ops: GodOp[] = [];
        let logs = 0;
        api.recorder = (op) => {
            const last = ops[ops.length - 1];
            if (op.kind === 'random' && last?.kind === 'random') last.count++;
            else if (op.kind !== 'log') ops.push(op);
            else if (logs++ < MAX_LOG_OPS) ops.push({ kind: 'log', line: op.line.slice(0, MAX_LOG_LINE) });
        };
        try {
            run();
        } finally {
            api.recorder = null;
        }
        return { ops, state: this.state };
    }
}

/**
 * Replay a script's ops on the real god, in order. The ops come from a
 * sandbox, so nothing about them is trusted: each is checked, and anything
 * malformed is dropped. They act only through the god's own API, with its
 * mana costs, action budget and target checks, exactly like a script in the
 * page. Call `api.beginTick()` first, as `dispatch` would.
 *
 * Returns false if the real world disagreed with the replica about an action
 * (which should never happen, and is logged).
 */
export function replayOps(api: GodApi, ops: unknown): boolean {
    if (!Array.isArray(ops)) return true;
    let inStep = true;
    let logs = 0;
    for (const op of ops as unknown[]) {
        if (typeof op !== 'object' || op === null) continue;
        const o = op as Record<string, unknown>;
        switch (o.kind) {
            case 'raise':
            case 'lower': {
                if (!isFiniteNumber(o.x) || !isFiniteNumber(o.y)) break;
                const result = o.kind === 'raise' ? api.raise(o.x, o.y) : api.lower(o.x, o.y);
                if (result.ok !== o.ok) inStep = false;
                break;
            }
            case 'cast': {
                if (!isPower(o.power) || !isFiniteNumber(o.tx) || !isFiniteNumber(o.ty)) break;
                if (api.cast(o.power, o.tx, o.ty).ok !== o.ok) inStep = false;
                break;
            }
            case 'order': {
                if (!Number.isInteger(o.walker) || !isFiniteNumber(o.tx) || !isFiniteNumber(o.ty)) break;
                if (api.order(o.walker as number, o.tx, o.ty).ok !== o.ok) inStep = false;
                break;
            }
            case 'dismiss': {
                if (!Number.isInteger(o.walker)) break;
                if (api.dismiss(o.walker as number).ok !== o.ok) inStep = false;
                break;
            }
            case 'removeBeacon': {
                if (api.removeBeacon().ok !== o.ok) inStep = false;
                break;
            }
            case 'policy': {
                if (typeof o.changes !== 'object' || o.changes === null) break;
                if (api.setPolicy(policySettings(o.changes)).ok !== o.ok) inStep = false;
                break;
            }
            case 'random': {
                if (!Number.isInteger(o.count) || (o.count as number) < 1) break;
                if ((o.count as number) > MAX_RANDOM_DRAWS) { inStep = false; break; }
                for (let i = 0; i < (o.count as number); i++) api.random();
                break;
            }
            case 'log': {
                if (typeof o.line !== 'string' || logs++ >= MAX_LOG_OPS) break;
                api.appendLog(o.line.slice(0, MAX_LOG_LINE));
                break;
            }
        }
    }
    if (!inStep) api.log('warning: the script\'s sandbox fell out of step with the game');
    return inStep;
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isPower(value: unknown): value is PowerKind {
    return typeof value === 'string' && Object.hasOwn(POWER_COSTS, value);
}
