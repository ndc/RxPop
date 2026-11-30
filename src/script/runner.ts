import type { World } from '../sim/world';
import type { WorldSnapshot } from '../sim/snapshot';
import type { TribeId } from '../sim/tribe';
import { controllerSource } from '../scripts';
import type { ScriptState } from './host';
import type { SandboxPort } from './protocol';
import { SandboxedScriptHost, type SandboxTimeouts, createWorkerPort } from './workerHost';

/** One tribe's script slot, as the script panel uses it. */
export interface TribeScript {
    /** Start `source` for the tribe, replacing whatever it ran before. */
    start(source: string): Promise<ScriptState>;
    stop(): void;
    readonly state: ScriptState;
}

/**
 * Every sandboxed script of one world, and the world's ticks. A tick is the
 * simulation followed by each script in tribe order, each waiting for the one
 * before (World.dispatchGods, but across sandboxes). Starting a script and
 * running a tick never overlap: they take turns in the order asked, so a
 * game plays the same way every time.
 */
export class ScriptRunner {
    private readonly hosts = new Map<TribeId, SandboxedScriptHost>();
    private queue: Promise<unknown> = Promise.resolve();
    private queued = 0;
    /** The world as it was when the tick now in progress began. */
    private tickStart: WorldSnapshot | null = null;
    private closed = false;

    constructor(
        private readonly world: World,
        private readonly createPort: () => SandboxPort = createWorkerPort,
        private readonly timeouts?: SandboxTimeouts,
    ) {}

    /** Whether a tick or a script start is still in progress. */
    get busy(): boolean {
        return this.queued > 0;
    }

    /** Start every tribe played by a script: its own source, or for an AI tribe its persona's script. */
    startControllerScripts(): Promise<ScriptState[]> {
        const starts: Promise<ScriptState>[] = [];
        for (const tribe of this.world.tribes) {
            const source = controllerSource(tribe.controller);
            if (source !== null) starts.push(this.start(tribe.id, source));
        }
        return Promise.all(starts);
    }

    /** Start `source` for `tribe` in a fresh sandbox, replacing any script it had. */
    start(tribe: TribeId, source: string): Promise<ScriptState> {
        return this.enqueue(async () => {
            if (this.closed) return 'stopped';
            this.hosts.get(tribe)?.stop();
            const host = new SandboxedScriptHost(this.world, this.world.god(tribe), source, this.createPort, this.timeouts);
            this.hosts.set(tribe, host);
            return host.start();
        });
    }

    stop(tribe: TribeId): void {
        this.hosts.get(tribe)?.stop();
    }

    state(tribe: TribeId): ScriptState {
        return this.hosts.get(tribe)?.state ?? 'stopped';
    }

    /** The script slot of one tribe. */
    forTribe(tribe: TribeId): TribeScript {
        const runner = this;
        return {
            start: (source) => runner.start(tribe, source),
            stop: () => runner.stop(tribe),
            get state() { return runner.state(tribe); },
        };
    }

    /**
     * Run one tick: the simulation, then every script in tribe order.
     *
     * When nothing else is queued the simulation runs before this returns, so
     * the world has already moved on when the caller next draws it (the game
     * loop's `alpha` assumes so; otherwise walkers would be drawn a tick behind
     * and snap back). Only the scripts' answers are waited for.
     */
    step(): Promise<void> {
        if (this.queued === 0 && !this.closed) {
            let events: ReturnType<World['stepSimulation']>;
            try {
                events = this.beginTick();
            } catch (error) {
                return Promise.reject(error);
            }
            return this.enqueue(() => this.finishTick(events));
        }
        return this.enqueue(async () => {
            if (this.closed) return;
            await this.finishTick(this.beginTick());
        });
    }

    /** Remember the world as it was, then run the simulation part of a tick. */
    private beginTick(): ReturnType<World['stepSimulation']> {
        this.tickStart = this.world.snapshot();
        try {
            return this.world.stepSimulation();
        } catch (error) {
            this.tickStart = null;
            throw error;
        }
    }

    /** Let every script hear the tick, in tribe order. */
    private async finishTick(events: ReturnType<World['stepSimulation']>): Promise<void> {
        try {
            const hosts = [...this.hosts.values()].sort((a, b) => a.tribe - b.tribe);
            for (const host of hosts) await host.runTick(events);
        } finally {
            this.tickStart = null;
        }
    }

    /**
     * A snapshot of the world between ticks, for saving: the world now, or if a
     * tick is half done (its scripts still answering), the world before it.
     */
    snapshot(): WorldSnapshot {
        return this.tickStart ?? this.world.snapshot();
    }

    /** Stop every script and close their sandboxes, for good: later starts and ticks do nothing. */
    stopAll(): void {
        this.closed = true;
        for (const host of this.hosts.values()) host.stop();
        this.hosts.clear();
    }

    private enqueue<T>(op: () => Promise<T>): Promise<T> {
        this.queued++;
        const run = this.queue.then(op);
        this.queue = run.catch(() => undefined);
        void run.finally(() => this.queued--).catch(() => undefined);
        return run;
    }
}
