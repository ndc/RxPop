import type { World } from '../sim/world';
import type { TribeId } from '../sim/tribe';
import { type GodApi, describeError } from './godApi';
import { personaScript } from '../scripts';
import { type GodFacade, createGodFacade } from './facade';

/** A script is disabled once its handlers throw this many times within ERROR_WINDOW_TICKS. */
export const MAX_ERRORS = 5;
export const ERROR_WINDOW_TICKS = 50;

export type ScriptState = 'running' | 'stopped' | 'failed';

/** A compiled script: the body of `function (god, rx) { ... }`. */
export type ScriptFunction = (god: GodFacade, rx: unknown) => void;

/** Compile a script with the page's own Function constructor. */
export function compileScript(source: string): ScriptFunction {
    return new Function('god', 'rx', `"use strict";\n${source}`) as ScriptFunction;
}

/**
 * Runs one tribe's script. The source is the body of a function called once
 * with `god` (a frozen facade of the tribe's GodApi, see facade.ts) and `rx` (the RxJS library, or whatever
 * library object the caller injects). The script sets up its handlers and
 * returns; from then on the game calls them at the end of each tick.
 *
 * This runs the script in the current realm with no sandbox around it. The
 * game never does that: it runs every script in a Web Worker through
 * SandboxedScriptHost (workerHost.ts), which uses this class inside the
 * locked-down worker. Use it directly only for trusted code, such as tests
 * and headless simulations.
 *
 * Errors never break the game. A handler that throws is logged; a script
 * whose handlers keep throwing is stopped, and so is one that fails to start.
 */
export class ScriptHost {
    private stateValue: ScriptState = 'stopped';
    private readonly errorTicks: number[] = [];

    constructor(
        readonly god: GodApi,
        readonly source: string,
        private readonly rx: unknown,
        /** Turns the source into the script's function (a sandbox passes its own, see lockdown.ts). */
        private readonly compile: (source: string) => ScriptFunction = compileScript,
    ) {}

    get state(): ScriptState {
        return this.stateValue;
    }

    get tribe(): TribeId {
        return this.god.tribe;
    }

    /** Start (or restart) the script from its source. */
    start(): ScriptState {
        this.stop();
        this.errorTicks.length = 0;
        this.god.onError((error, event) => this.handlerFailed(error, String(event)));
        try {
            // The script is the body of `function (god, rx) { ... }`.
            const run = this.compile(this.source);
            this.stateValue = 'running';
            run(createGodFacade(this.god), this.rx);
            this.god.log('script started');
        } catch (error) {
            this.fail(`script failed to start: ${describeError(error)}`);
        }
        return this.stateValue;
    }

    /** Stop the script: all of its handlers are removed. */
    stop(): void {
        if (this.stateValue === 'running') this.god.log('script stopped');
        this.god.removeAllListeners();
        this.god.onError(null);
        this.stateValue = 'stopped';
    }

    private handlerFailed(error: unknown, event: string): void {
        if (this.stateValue !== 'running') return;
        const tick = this.god.tick;
        this.god.log(`error in ${event} handler: ${describeError(error)}`);
        this.errorTicks.push(tick);
        while (this.errorTicks.length && this.errorTicks[0] <= tick - ERROR_WINDOW_TICKS) this.errorTicks.shift();
        if (this.errorTicks.length >= MAX_ERRORS) {
            this.fail(`script disabled: ${MAX_ERRORS} errors in ${ERROR_WINDOW_TICKS} ticks`);
        }
    }

    private fail(message: string): void {
        this.god.removeAllListeners();
        this.god.log(message);
        this.stateValue = 'failed';
    }
}

/**
 * Start a host for every tribe played by a script: its own source, or for an
 * AI tribe the built-in script of its persona. `rx` is the library handed to
 * scripts as `rx`. Throws RangeError for an unknown persona.
 */
export function startScripts(world: World, rx: unknown): ScriptHost[] {
    const hosts: ScriptHost[] = [];
    for (const tribe of world.tribes) {
        const controller = tribe.controller;
        if (controller.kind === 'human') continue;
        const source = controller.kind === 'script' ? controller.source : personaScript(controller.persona);
        const host = new ScriptHost(world.god(tribe.id), source, rx);
        host.start();
        hosts.push(host);
    }
    return hosts;
}
