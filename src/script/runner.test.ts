import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import { Heightmap } from '../sim/heightmap';
import { World } from '../sim/world';
import { PLAYER, RIVAL } from '../sim/tribe';
import { READY, type SandboxPort, type ToSandbox } from './protocol';
import { createSandbox } from './sandbox';
import { ScriptRunner } from './runner';

/** An in-process sandbox behind a Worker-like boundary (copied, asynchronous messages). */
function inProcessPort(): SandboxPort {
    let terminated = false;
    const port: SandboxPort = {
        onmessage: null,
        postMessage(message: ToSandbox) {
            const copy = structuredClone(message);
            queueMicrotask(() => { if (!terminated) handle(copy); });
        },
        terminate() { terminated = true; },
    };
    const handle = createSandbox(rx, (reply) => {
        const copy = structuredClone(reply);
        queueMicrotask(() => { if (!terminated) port.onmessage?.({ data: copy }); });
    });
    queueMicrotask(() => port.onmessage?.({ data: READY }));
    return port;
}

const TIMEOUTS = { load: 1000, start: 1000, tick: 1000 };

function world(): World {
    const w = new World(new Heightmap(16), 1, [{ kind: 'human' }, { kind: 'script', source: '' }]);
    w.tribes[PLAYER].mana = 100;
    w.tribes[RIVAL].mana = 100;
    return w;
}

describe('ScriptRunner', () => {
    it('runs ticks and script starts one after another, in the order asked', async () => {
        const w = world();
        const runner = new ScriptRunner(w, inProcessPort, TIMEOUTS);
        const logTicks = `god.on('tick', ({ tick }) => god.log('heard', tick));`;
        void runner.start(RIVAL, logTicks);
        const ticks = [runner.step(), runner.step()];
        void runner.start(PLAYER, logTicks); // asked for after two ticks: hears only the third
        ticks.push(runner.step());
        expect(runner.busy).toBe(true);
        await Promise.all(ticks);
        expect(runner.busy).toBe(false);
        expect(w.tick).toBe(3);
        expect(w.god(RIVAL).logs.filter((l) => l.includes('heard'))).toEqual(['[1] heard 1', '[2] heard 2', '[3] heard 3']);
        expect(w.god(PLAYER).logs.filter((l) => l.includes('heard'))).toEqual(['[3] heard 3']);
    });

    it('starts the scripts of script- and AI-controlled tribes', async () => {
        const w = new World(new Heightmap(16), 1, [{ kind: 'human' }, { kind: 'ai', persona: 'builder' }]);
        const runner = new ScriptRunner(w, inProcessPort, TIMEOUTS);
        expect(await runner.startControllerScripts()).toEqual(['running']);
        expect(runner.state(RIVAL)).toBe('running');
        expect(runner.state(PLAYER)).toBe('stopped');
    });

    it('a tribe\'s script slot starts, replaces and stops its script', async () => {
        const w = world();
        const runner = new ScriptRunner(w, inProcessPort, TIMEOUTS);
        const slot = runner.forTribe(PLAYER);
        await slot.start(`god.on('tick', () => god.log('first'));`);
        await slot.start(`god.on('tick', () => god.log('second'));`);
        await runner.step();
        slot.stop();
        await runner.step();
        expect(slot.state).toBe('stopped');
        expect(w.god(PLAYER).logs.filter((l) => /first|second/.test(l))).toEqual(['[1] second']);
    });

    it('saves from before a half-done tick', async () => {
        const w = world();
        // A sandbox whose answers for ticks wait until released.
        let release: (() => void) | null = null;
        const heldPort = (): SandboxPort => {
            const port = inProcessPort();
            const post = port.postMessage.bind(port);
            port.postMessage = (m) => {
                if (m.type === 'run') release = () => post(m);
                else post(m);
            };
            return port;
        };
        const runner = new ScriptRunner(w, heldPort, TIMEOUTS);
        await runner.start(RIVAL, `god.on('tick', () => god.raise(5, 5));`);
        const between = JSON.stringify(runner.snapshot());
        const tick = runner.step();
        while (!release) await Promise.resolve(); // the simulation has run; the script has not answered
        expect(w.tick).toBe(1);
        expect(JSON.stringify(runner.snapshot())).toBe(between);
        (release as () => void)();
        await tick;
        expect(runner.snapshot().tick).toBe(1);
        expect(w.heightmap.get(5, 5)).toBe(1);
    });

    it('runs the simulation before step returns when nothing else is queued', async () => {
        const w = world();
        const runner = new ScriptRunner(w, inProcessPort, TIMEOUTS);
        await runner.start(RIVAL, `god.on('tick', () => god.log('heard'));`);
        const tick = runner.step();
        // Drawn straight after this (same frame), the world must already be on tick 1.
        expect(w.tick).toBe(1);
        expect(runner.busy).toBe(true); // the script has not answered yet
        await tick;
        expect(w.god(RIVAL).logs.filter((l) => l.includes('heard'))).toEqual(['[1] heard']);
    });

    it('does nothing more once stopped for good', async () => {
        const w = world();
        const runner = new ScriptRunner(w, inProcessPort, TIMEOUTS);
        await runner.start(RIVAL, '');
        runner.stopAll();
        await runner.step();
        expect(await runner.start(RIVAL, '')).toBe('stopped');
        expect(w.tick).toBe(0);
    });
});
