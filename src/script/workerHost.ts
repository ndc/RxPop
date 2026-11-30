import type { World, GameEvent } from '../sim/world';
import type { TribeId } from '../sim/tribe';
import type { GodApi } from './godApi';
import type { ScriptState } from './host';
import { type FromSandbox, READY, type SandboxPort, type ToSandbox, isReply } from './protocol';
import { replayOps } from './runtime';

/** How long a script may take to answer for one tick before it is stopped. */
export const TICK_TIMEOUT_MS = 500;
/** How long a script's top level may take to run. */
export const START_TIMEOUT_MS = 2000;
/** How long a new sandbox may take to load (its code may still be downloading). */
export const LOAD_TIMEOUT_MS = 30_000;

export interface SandboxTimeouts {
    load: number;
    start: number;
    tick: number;
}

const DEFAULT_TIMEOUTS: SandboxTimeouts = { load: LOAD_TIMEOUT_MS, start: START_TIMEOUT_MS, tick: TICK_TIMEOUT_MS };
/** The id `pending` waits on while a new sandbox loads. */
const LOADING = 0;

/** A sandbox in a Web Worker, as the game makes them. */
export function createWorkerPort(): SandboxPort {
    return new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' }) as unknown as SandboxPort;
}

/**
 * Runs one tribe's script in a sandbox (a Web Worker): the script never shares
 * the page, the DOM, storage or the real world with the game. Each tick the
 * sandbox gets a snapshot of the world, the script plays in a replica, and
 * what its god did is replayed here on the real world (see runtime.ts), so a
 * game plays exactly as if the script had run in the page.
 *
 * The game waits for the answer before the next tick (lockstep). A script
 * that takes too long, such as one stuck in an endless loop, has its sandbox
 * killed and is marked failed; the game carries on. Errors inside the script
 * are handled in the sandbox, as by ScriptHost.
 */
export class SandboxedScriptHost {
    private stateValue: ScriptState = 'stopped';
    private port: SandboxPort | null = null;
    private nextId = 1;
    private pending: { id: number; done: (reply: FromSandbox | null) => void; timer: ReturnType<typeof setTimeout> } | null = null;

    constructor(
        private readonly world: World,
        readonly god: GodApi,
        readonly source: string,
        private readonly createPort: () => SandboxPort = createWorkerPort,
        private readonly timeouts: SandboxTimeouts = DEFAULT_TIMEOUTS,
    ) {}

    get state(): ScriptState {
        return this.stateValue;
    }

    get tribe(): TribeId {
        return this.god.tribe;
    }

    /** Whether a request to the sandbox is waiting for its answer. */
    get busy(): boolean {
        return this.pending !== null;
    }

    /** Start (or restart) the script in a new sandbox. Resolves once it has started (or failed). */
    async start(): Promise<ScriptState> {
        this.stop();
        let port: SandboxPort;
        try {
            port = this.createPort();
        } catch (error) {
            this.fail(`script failed to start: no sandbox (${String(error)})`);
            return this.stateValue;
        }
        this.port = port;
        port.onmessage = (event) => this.received(port, event.data);
        const loaded = await this.wait(LOADING, this.timeouts.load, 'its sandbox did not load');
        if (!loaded) return this.stateValue;
        const reply = await this.request(
            { type: 'start', id: this.nextId++, tribe: this.tribe, source: this.source, snapshot: this.world.snapshot() },
            this.timeouts.start,
        );
        if (reply) this.apply(reply);
        return this.stateValue;
    }

    /**
     * Let the script hear this tick's events (World.stepSimulation) and act.
     * Call for each scripted tribe in tribe order, each after the one before has
     * finished, as World.dispatchGods would.
     */
    async runTick(events: readonly GameEvent[]): Promise<void> {
        if (this.stateValue !== 'running' || !this.port) return;
        const reply = await this.request(
            { type: 'run', id: this.nextId++, phase: 'god', snapshot: this.world.snapshot(), events: [...events] },
            this.timeouts.tick,
        );
        if (reply) this.apply(reply);
    }

    /** Stop the script: its sandbox is closed. */
    stop(): void {
        if (this.stateValue === 'running') this.god.log('script stopped');
        this.close();
        this.stateValue = 'stopped';
    }

    private request(message: ToSandbox, timeoutMs: number): Promise<FromSandbox | null> {
        const reply = this.wait(message.id, timeoutMs,
            `it took longer than ${timeoutMs} ms to answer (an endless loop?)`);
        this.port!.postMessage(message);
        return reply;
    }

    /** Wait for the reply with `id` (or, for LOADING, the sandbox's ready message). */
    private wait(id: number, timeoutMs: number, whyLate: string): Promise<FromSandbox | null> {
        return new Promise((resolve) => {
            const timer = setTimeout(() => this.fail(`script stopped: ${whyLate}`), timeoutMs);
            this.pending = { id, done: resolve, timer };
        });
    }

    /** A message from the sandbox. Anything but what is awaited is ignored. */
    private received(port: SandboxPort, data: unknown): void {
        const pending = this.pending;
        if (port !== this.port || !pending) return;
        if (pending.id === LOADING) {
            if (data === READY) this.settle({ type: 'reply', id: LOADING, ops: [], state: 'stopped' });
            return;
        }
        if (isReply(data) && data.id === pending.id) this.settle(data);
    }

    private apply(reply: FromSandbox): void {
        this.god.beginTick();
        replayOps(this.god, reply.ops);
        if (reply.state === 'running') {
            this.stateValue = 'running';
        } else {
            this.close();
            this.stateValue = reply.state;
        }
    }

    private settle(reply: FromSandbox | null): void {
        const pending = this.pending;
        if (!pending) return;
        this.pending = null;
        clearTimeout(pending.timer);
        pending.done(reply);
    }

    private close(): void {
        this.settle(null);
        if (this.port) {
            this.port.onmessage = null;
            this.port.terminate();
            this.port = null;
        }
    }

    private fail(message: string): void {
        this.close();
        this.god.log(message);
        this.stateValue = 'failed';
    }
}
