import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import { Heightmap } from '../sim/heightmap';
import { World } from '../sim/world';
import { type Controller, PLAYER, RIVAL } from '../sim/tribe';
import { ERROR_WINDOW_TICKS, MAX_ERRORS, ScriptHost, startScripts } from './host';

/** All land (tiles 1..14), nowhere flat. */
function bumpy(): Heightmap {
    const map = new Heightmap(16);
    for (let y = 1; y <= 15; y++) for (let x = 1; x <= 15; x++) map.raise(x, y);
    for (let y = 2; y < 15; y++) for (let x = 2; x < 15; x++) if ((x + y) % 2 === 0) map.raise(x, y);
    return map;
}

function scriptWorld(source: string): { world: World; host: ScriptHost } {
    const controllers: Controller[] = [{ kind: 'human' }, { kind: 'script', source }];
    const world = new World(bumpy(), 1, controllers);
    const [host] = startScripts(world, rx);
    return { world, host };
}

describe('ScriptHost', () => {
    it('runs a script that acts through the god API', () => {
        const { world, host } = scriptWorld(`
            god.once('tick', () => god.raise(8, 8));
        `);
        const before = world.heightmap.get(8, 8);
        world.step();
        expect(host.state).toBe('running');
        expect(world.heightmap.get(8, 8)).toBe(before + 1);
    });

    it('hands the script the RxJS library as rx', () => {
        const { world, host } = scriptWorld(`
            const { fromEvent, filter } = rx;
            fromEvent(god, 'tick')
                .pipe(filter((e) => e.tick % 10 === 0))
                .subscribe((e) => god.log('second', e.tick / 10));
        `);
        for (let i = 0; i < 25; i++) world.step();
        expect(host.god.logs.filter((l) => l.includes('second'))).toEqual(['[10] second 1', '[20] second 2']);
    });

    it('starts only for tribes controlled by a script', () => {
        const world = new World(bumpy(), 1, [{ kind: 'human' }, { kind: 'script', source: '' }, { kind: 'human' }]);
        const hosts = startScripts(world, rx);
        expect(hosts.map((h) => h.tribe)).toEqual([RIVAL]);
    });

    it('a script that fails to start is marked failed and the game goes on', () => {
        for (const source of ['this is not javascript', 'throw new Error("nope")']) {
            const { world, host } = scriptWorld(source);
            expect(host.state).toBe('failed');
            expect(host.god.logs.at(-1)).toMatch(/failed to start/);
            expect(() => world.step()).not.toThrow();
        }
    });

    it('logs a handler that fails now and then, and keeps running', () => {
        const { world, host } = scriptWorld(`
            god.on('tick', ({ tick }) => { if (tick === 3) throw new Error('oops'); });
        `);
        for (let i = 0; i < 10; i++) world.step();
        expect(host.state).toBe('running');
        expect(host.god.logs).toContain('[3] error in tick handler: Error: oops');
    });

    it(`disables a script that fails ${MAX_ERRORS} times within ${ERROR_WINDOW_TICKS} ticks`, () => {
        const { world, host } = scriptWorld(`
            god.on('tick', () => { throw new Error('always'); });
        `);
        for (let i = 0; i < MAX_ERRORS + 5; i++) world.step();
        expect(host.state).toBe('failed');
        const errors = host.god.logs.filter((l) => l.includes('always'));
        expect(errors).toHaveLength(MAX_ERRORS); // nothing more runs once disabled
        expect(host.god.logs.at(-1)).toMatch(/disabled/);
    });

    it('stop removes the script\'s handlers', () => {
        const { world, host } = scriptWorld(`
            god.on('tick', () => god.log('tick'));
        `);
        world.step();
        host.stop();
        world.step();
        expect(host.state).toBe('stopped');
        expect(host.god.logs.filter((l) => l.endsWith('tick'))).toHaveLength(1);
    });

    it('start restarts the script cleanly (no doubled handlers)', () => {
        const { world, host } = scriptWorld(`
            god.on('tick', () => god.log('tick'));
        `);
        host.start();
        world.step();
        expect(host.god.logs.filter((l) => l.endsWith('tick'))).toHaveLength(1);
    });

    it('runs the same way every time from the same seed', () => {
        const source = `
            let x = 2;
            god.on('tick', ({ tick }) => { if (tick % 3 === 0) god.raise(x++ % 14 + 1, 7); });
        `;
        const run = () => {
            const { world } = scriptWorld(source);
            world.spawnWalkers(5, PLAYER);
            for (let i = 0; i < 200; i++) world.step();
            return [world.tribes[RIVAL].mana, world.heightmap.version];
        };
        expect(run()).toEqual(run());
    });

    it('hands scripts a frozen god without the world or host-side methods', () => {
        const { world, host } = scriptWorld(`
            god.log('world', typeof god.world);
            for (const name of ['dispatch', 'onError', 'removeAllListeners', 'emitter', 'logs']) {
                god.log(name, typeof god[name]);
            }
            god.log('frozen', Object.isFrozen(god));
            try { god.tribe = 0; } catch (e) { god.log('assign', e.name); }
            god.log('proto', Object.getPrototypeOf(god) === Object.prototype);
        `);
        expect(host.state).toBe('running');
        expect(host.god.logs).toEqual([
            '[0] world undefined',
            '[0] dispatch undefined',
            '[0] onError undefined',
            '[0] removeAllListeners undefined',
            '[0] emitter undefined',
            '[0] logs undefined',
            '[0] frozen true',
            '[0] assign TypeError',
            '[0] proto true',
            '[0] script started',
        ]);
        expect(() => world.step()).not.toThrow();
    });

    it('the facade shows live values', () => {
        const { world, host } = scriptWorld(`
            god.on('tick', () => god.log('tick', god.tick, 'mana', god.mana));
        `);
        world.tribes[RIVAL].mana = 7;
        world.step();
        expect(host.god.logs).toContain('[1] tick 1 mana 7');
    });

    it('scripts are plain JavaScript: RxJS is optional', () => {
        const { world, host } = scriptWorld(`
            let seen = 0;
            god.on('tick', () => { seen++; });
            god.on('tick', ({ tick }) => { if (tick === 5) god.log('seen', seen); });
        `);
        for (let i = 0; i < 5; i++) world.step();
        expect(host.god.logs).toContain('[5] seen 5');
    });
});
