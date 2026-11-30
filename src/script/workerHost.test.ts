import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import { Heightmap, generateIsland } from '../sim/heightmap';
import { World } from '../sim/world';
import { findStartPositions } from '../sim/startPositions';
import { type Controller, PLAYER, RIVAL } from '../sim/tribe';
import { personaScript } from '../scripts';
import { startScripts } from './host';
import { READY, type SandboxPort, type ToSandbox } from './protocol';
import { createSandbox } from './sandbox';
import { SandboxedScriptHost } from './workerHost';

/**
 * A sandbox in this process, behind the same kind of boundary as a Worker:
 * messages are copied with structuredClone and arrive asynchronously.
 */
function inProcessPort(): SandboxPort & { terminated: boolean } {
    const port: SandboxPort & { terminated: boolean } = {
        terminated: false,
        onmessage: null,
        postMessage(message: ToSandbox) {
            const copy = structuredClone(message);
            queueMicrotask(() => { if (!port.terminated) handle(copy); });
        },
        terminate() { port.terminated = true; },
    };
    const handle = createSandbox(rx, (reply) => {
        const copy = structuredClone(reply);
        queueMicrotask(() => { if (!port.terminated) port.onmessage?.({ data: copy }); });
    });
    queueMicrotask(() => port.onmessage?.({ data: READY }));
    return port;
}

/** A sandbox that loads but never answers, like one stuck in `while (true) {}`. */
function stuckPort(loads = true): SandboxPort & { terminated: boolean } {
    const port: SandboxPort & { terminated: boolean } = {
        terminated: false, onmessage: null, postMessage() {}, terminate() { port.terminated = true; },
    };
    if (loads) queueMicrotask(() => port.onmessage?.({ data: READY }));
    return port;
}

const FAST = { load: 50, start: 50, tick: 50 };

function scriptWorld(source: string): World {
    return new World(new Heightmap(16), 1, [{ kind: 'human' }, { kind: 'script', source }]);
}

describe('SandboxedScriptHost', () => {
    it('runs a script in its sandbox and replays its actions on the real world', async () => {
        const world = scriptWorld('');
        world.tribes[RIVAL].mana = 100;
        const host = new SandboxedScriptHost(world, world.god(RIVAL), `god.on('tick', () => god.raise(4, 4));`, inProcessPort, FAST);
        expect(await host.start()).toBe('running');
        await host.runTick(world.stepSimulation());
        expect(world.heightmap.get(4, 4)).toBe(1);
        expect(host.god.logs).toEqual(['[0] script started']);
    });

    it('plays a whole game exactly like scripts in the page', async () => {
        const controllers: Controller[] = [{ kind: 'ai', persona: 'builder' }, { kind: 'ai', persona: 'builder' }];
        const game = () => {
            const world = new World(generateIsland(32, 5), 5, controllers);
            const [a, b] = findStartPositions(world.heightmap)!;
            world.spawnWalkersNear(10, PLAYER, a.tx, a.ty);
            world.spawnWalkersNear(10, RIVAL, b.tx, b.ty);
            return world;
        };
        const direct = game();
        startScripts(direct, rx);
        const sandboxed = game();
        const hosts = sandboxed.tribes.map((t) => new SandboxedScriptHost(
            sandboxed, sandboxed.god(t.id), personaScript('builder'), inProcessPort, { load: 1000, start: 1000, tick: 1000 },
        ));
        for (const host of hosts) await host.start();
        for (let tick = 0; tick < 600; tick++) {
            direct.step();
            const events = sandboxed.stepSimulation();
            for (const host of hosts) await host.runTick(events);
        }
        expect(JSON.stringify(sandboxed.snapshot())).toBe(JSON.stringify(direct.snapshot()));
    });

    it('kills a sandbox that stops answering, and the game carries on', async () => {
        const world = scriptWorld('');
        let port!: ReturnType<typeof stuckPort>;
        const host = new SandboxedScriptHost(world, world.god(RIVAL), 'while (true) {}', () => (port = stuckPort()), FAST);
        expect(await host.start()).toBe('failed');
        expect(port.terminated).toBe(true);
        expect(host.god.logs.at(-1)).toMatch(/took longer than 50 ms/);
        await host.runTick(world.stepSimulation()); // a failed script is skipped at once
        expect(host.busy).toBe(false);
    });

    it('a sandbox that never loads is marked failed', async () => {
        const world = scriptWorld('');
        const host = new SandboxedScriptHost(world, world.god(RIVAL), '', () => stuckPort(false), FAST);
        expect(await host.start()).toBe('failed');
        expect(host.god.logs.at(-1)).toMatch(/did not load/);
    });

    it('a script that hangs mid-game is stopped too', async () => {
        const world = scriptWorld('');
        let answer = true;
        const host = new SandboxedScriptHost(world, world.god(RIVAL), '', () => {
            const real = inProcessPort();
            const post = real.postMessage.bind(real);
            real.postMessage = (m) => { if (answer) post(m); };
            return real;
        }, FAST);
        expect(await host.start()).toBe('running');
        answer = false;
        await host.runTick(world.stepSimulation());
        expect(host.state).toBe('failed');
    });

    it('ignores messages that are not the awaited reply', async () => {
        const world = scriptWorld('');
        world.tribes[RIVAL].mana = 100;
        const port = stuckPort(false);
        const host = new SandboxedScriptHost(world, world.god(RIVAL), '', () => port, FAST);
        const started = host.start();
        const send = (data: unknown) => (port.onmessage as (e: { data: unknown }) => void)({ data });
        send({ type: 'reply', id: 1, ops: [{ kind: 'raise', x: 1, y: 1, ok: true }], state: 'running' }); // before ready
        send(READY);
        await new Promise((resolve) => setTimeout(resolve)); // the start request goes out
        send('hello');
        send({ type: 'reply', id: 99, ops: [{ kind: 'raise', x: 1, y: 1, ok: true }], state: 'running' });
        send({ type: 'reply', id: 1, ops: [], state: 'hacked' });
        send({ type: 'reply', id: 1, ops: [{ kind: 'raise', x: 2, y: 2, ok: true }], state: 'running' });
        expect(await started).toBe('running');
        expect(world.heightmap.get(1, 1)).toBe(0);
        expect(world.heightmap.get(2, 2)).toBe(1);
    });

    it('a script that fails to start is marked failed and its sandbox closed', async () => {
        const world = scriptWorld('');
        let port!: ReturnType<typeof inProcessPort>;
        const host = new SandboxedScriptHost(world, world.god(RIVAL), 'nope nope', () => (port = inProcessPort()), FAST);
        expect(await host.start()).toBe('failed');
        expect(port.terminated).toBe(true);
        expect(host.god.logs.at(-1)).toMatch(/failed to start/);
    });

    it('stop closes the sandbox, and start opens a new one', async () => {
        const world = scriptWorld('');
        const ports: ReturnType<typeof inProcessPort>[] = [];
        const host = new SandboxedScriptHost(world, world.god(RIVAL), `god.on('tick', () => god.log('tick'));`, () => {
            ports.push(inProcessPort());
            return ports.at(-1)!;
        }, FAST);
        await host.start();
        host.stop();
        expect(host.state).toBe('stopped');
        expect(ports[0].terminated).toBe(true);
        await host.runTick(world.stepSimulation());
        expect(host.god.logs.filter((l) => l.endsWith('tick'))).toEqual([]);
        await host.start();
        await host.runTick(world.stepSimulation());
        expect(ports).toHaveLength(2);
        expect(host.god.logs.filter((l) => l.endsWith('tick'))).toEqual(['[2] tick']);
    });
});
