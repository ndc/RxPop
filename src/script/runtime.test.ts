import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import { Heightmap, generateIsland } from '../sim/heightmap';
import { World } from '../sim/world';
import { Walker } from '../sim/walker';
import { findStartPositions } from '../sim/startPositions';
import { type Controller, PLAYER, RIVAL } from '../sim/tribe';
import { personaScript } from '../scripts';
import gardener from '../scripts/examples/gardener.js?raw';
import defender from '../scripts/examples/defender.js?raw';
import { startScripts } from './host';
import { MAX_LOG_OPS, ScriptRuntime, replayOps } from './runtime';

/** A fresh two-tribe game on a generated island, as the game sets one up. */
function newGame(controllers: Controller[], seed = 7, size = 32): World {
    const world = new World(generateIsland(size, seed), seed, controllers);
    const starts = findStartPositions(world.heightmap);
    if (!starts) throw new Error('no start positions');
    world.spawnWalkersNear(10, PLAYER, starts[0].tx, starts[0].ty);
    world.spawnWalkersNear(10, RIVAL, starts[1].tx, starts[1].ty);
    return world;
}

function sourceFor(c: Controller): string {
    if (c.kind === 'script') return c.source;
    if (c.kind === 'ai') return personaScript(c.persona);
    throw new Error('not scripted');
}

/**
 * Play `world`'s scripts the sandboxed way, in-process: each runs against
 * replicas built from snapshots, and its ops are replayed on `world`.
 * Returns a function that advances one tick.
 */
function sandboxed(world: World): { step: () => void; runtimes: ScriptRuntime[] } {
    const runtimes = world.tribes
        .filter((t) => t.controller.kind !== 'human')
        .map((t) => new ScriptRuntime(t.id, sourceFor(t.controller), rx));
    for (const runtime of runtimes) {
        const api = world.god(runtime.tribe);
        api.beginTick();
        replayOps(api, runtime.start(world.snapshot()).ops);
    }
    const step = () => {
        const events = world.stepSimulation();
        for (const runtime of runtimes) {
            const api = world.god(runtime.tribe);
            api.beginTick();
            expect(replayOps(api, runtime.tick(world.snapshot(), events).ops)).toBe(true);
        }
    };
    return { step, runtimes };
}

describe('ScriptRuntime + replayOps', () => {
    it('plays a whole game exactly as scripts in the page would', () => {
        const controllers: Controller[] = [{ kind: 'script', source: gardener }, { kind: 'ai', persona: 'builder' }];
        const direct = newGame(controllers);
        startScripts(direct, rx);
        const viaSandbox = newGame(controllers);
        const { step } = sandboxed(viaSandbox);

        for (let tick = 1; tick <= 3000; tick++) {
            direct.step();
            step();
            if (tick % 500 === 0) {
                expect(JSON.stringify(viaSandbox.snapshot())).toBe(JSON.stringify(direct.snapshot()));
            }
        }
        expect(viaSandbox.god(RIVAL).logs).toEqual(direct.god(RIVAL).logs);
        expect(viaSandbox.god(PLAYER).logs).toEqual(direct.god(PLAYER).logs);
        expect(direct.buildings.length).toBeGreaterThan(0); // the game really went somewhere
    });

    it('keeps the defender (RxJS) in step too', () => {
        const controllers: Controller[] = [{ kind: 'script', source: defender }, { kind: 'ai', persona: 'builder' }];
        const direct = newGame(controllers, 11);
        startScripts(direct, rx);
        const viaSandbox = newGame(controllers, 11);
        const { step } = sandboxed(viaSandbox);
        for (let tick = 1; tick <= 1500; tick++) {
            direct.step();
            step();
        }
        expect(JSON.stringify(viaSandbox.snapshot())).toBe(JSON.stringify(direct.snapshot()));
    });

    it('never touches the real world while the script runs', () => {
        const world = new World(new Heightmap(16), 1, [{ kind: 'human' }, { kind: 'script', source: '' }]);
        const runtime = new ScriptRuntime(RIVAL, `god.on('tick', () => { god.raise(3, 3); god.random(); god.random(); });`, rx);
        runtime.start(world.snapshot());
        const before = JSON.stringify(world.snapshot());
        const events = world.stepSimulation();
        const afterSim = JSON.stringify(world.snapshot());
        const reply = runtime.tick(world.snapshot(), events);
        expect(JSON.stringify(world.snapshot())).toBe(afterSim);
        expect(afterSim).not.toBe(before); // the tick did run
        expect(reply.ops).toEqual([{ kind: 'raise', x: 3, y: 3, ok: true }, { kind: 'random', count: 2 }]);
    });

    it('records no actions refused for the budget, and caps the log', () => {
        const world = new World(new Heightmap(16), 1, [{ kind: 'human' }, { kind: 'script', source: '' }]);
        world.tribes[RIVAL].mana = 1000;
        const runtime = new ScriptRuntime(RIVAL, `
            god.on('tick', () => {
                for (let i = 0; i < 10000; i++) { god.raise(4, 4); god.log('spam', i); }
            });`, rx);
        runtime.start(world.snapshot());
        const reply = runtime.tick(world.snapshot(), world.stepSimulation());
        expect(reply.ops.filter((o) => o.kind === 'raise')).toHaveLength(3);
        expect(reply.ops.filter((o) => o.kind === 'log')).toHaveLength(MAX_LOG_OPS);
    });

    it('reports a script that fails to start', () => {
        const world = new World(new Heightmap(16), 1, [{ kind: 'human' }, { kind: 'script', source: '' }]);
        const reply = new ScriptRuntime(RIVAL, 'nope nope', rx).start(world.snapshot());
        expect(reply.state).toBe('failed');
        expect(reply.ops.at(-1)).toMatchObject({ kind: 'log', line: expect.stringMatching(/failed to start/) });
    });
});

describe('replayOps', () => {
    const world = () => new World(new Heightmap(16), 1, [{ kind: 'human' }, { kind: 'human' }]);

    it('drops malformed ops and acts only through the god API', () => {
        const w = world();
        w.tribes[RIVAL].mana = 1000;
        const api = w.god(RIVAL);
        api.beginTick();
        const before = w.heightmap.get(5, 5);
        replayOps(api, [
            null, 42, 'raise', { kind: 'nuke' },
            { kind: 'raise', x: '5', y: 5, ok: true },
            { kind: 'raise', x: NaN, y: 5, ok: true },
            { kind: 'cast', power: 'constructor', tx: 1, ty: 1, ok: true },
            { kind: 'random', count: -3 },
            { kind: 'log', line: { toString: () => 'x' } },
            { kind: 'raise', x: 5, y: 5, ok: true },
        ]);
        expect(w.heightmap.get(5, 5)).toBe(before + 1);
        expect(api.logs).toEqual([]);
        expect(replayOps(api, 'not an array')).toBe(true);
    });

    it('replays orders, dropping malformed ones', () => {
        const w = world();
        for (let y = 1; y <= 15; y++) for (let x = 1; x <= 15; x++) w.heightmap.raise(x, y);
        w.walkers.push(new Walker(7, 3, 3, 1, RIVAL));
        const api = w.god(RIVAL);
        api.beginTick();
        expect(replayOps(api, [
            { kind: 'order', walker: '7', tx: 9, ty: 9, ok: true },
            { kind: 'order', walker: 7, tx: Infinity, ty: 9, ok: true },
            { kind: 'dismiss', walker: 7.5, ok: true },
            { kind: 'order', walker: 7, tx: 9, ty: 9, ok: true },
        ])).toBe(true);
        expect(w.walkers[0].seeking).toEqual({ tx: 9, ty: 9 });
        expect(replayOps(api, [{ kind: 'dismiss', walker: 7, ok: true }])).toBe(true);
        expect(w.walkers[0].isOrdered).toBe(false);
    });

    it('replays beacon removals', () => {
        const w = world();
        for (let y = 1; y <= 15; y++) for (let x = 1; x <= 15; x++) w.heightmap.raise(x, y);
        const api = w.god(RIVAL);
        api.beginTick();
        api.cast('beacon', 5, 5);
        expect(replayOps(api, [{ kind: 'removeBeacon', ok: true }])).toBe(true);
        expect(w.tribes[RIVAL].beacon).toBeNull();
        expect(replayOps(api, [{ kind: 'removeBeacon', ok: true }])).toBe(false); // none left: out of step
    });

    it('cannot exceed the action budget or spend mana the tribe does not have', () => {
        const w = world();
        w.tribes[RIVAL].mana = 1000;
        const api = w.god(RIVAL);
        api.beginTick();
        const raise = { kind: 'raise', x: 6, y: 6, ok: true };
        expect(replayOps(api, [raise, raise, raise, raise])).toBe(false); // the 4th is refused
        expect(w.heightmap.get(6, 6)).toBe(3);
        w.tribes[RIVAL].mana = 0;
        api.beginTick();
        expect(replayOps(api, [{ kind: 'raise', x: 9, y: 9, ok: true }])).toBe(false);
        expect(w.heightmap.get(9, 9)).toBe(0);
        expect(api.logs.at(-1)).toMatch(/out of step/);
    });
});
