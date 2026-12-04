import { describe, expect, it, vi } from 'vitest';
import { fromEvent, filter, map, take, toArray } from 'rxjs';
import { Heightmap } from '../sim/heightmap';
import { DROWN_LOSS_TICKS, ORDER_COST, Walker } from '../sim/walker';
import { World } from '../sim/world';
import { STARTING_MANA } from '../sim/mana';
import { type Controller, PLAYER, RIVAL } from '../sim/tribe';
import { GodEmitter } from './emitter';
import { ACTIONS_PER_TICK, HOMELESS_NOTICE_TICKS } from './godApi';

const TWO_HUMANS: Controller[] = [{ kind: 'human' }, { kind: 'human' }];

/** All land (tiles 1..14), nowhere flat, so walkers never settle. */
function bumpyWorld(): World {
    const map = new Heightmap(16);
    for (let y = 1; y <= 15; y++) for (let x = 1; x <= 15; x++) map.raise(x, y);
    for (let y = 2; y < 15; y++) for (let x = 2; x < 15; x++) if ((x + y) % 2 === 0) map.raise(x, y);
    return new World(map, 1, TWO_HUMANS);
}

describe('GodEmitter', () => {
    type Events = { ping: number; pong: string };

    it('calls handlers with the payload, until they are removed', () => {
        const e = new GodEmitter<Events>();
        const seen: number[] = [];
        const handler = (n: number) => seen.push(n);
        e.on('ping', handler);
        e.emit('ping', 1);
        e.off('ping', handler);
        e.emit('ping', 2);
        expect(seen).toEqual([1]);
    });

    it('on returns a function that unsubscribes', () => {
        const e = new GodEmitter<Events>();
        const seen: number[] = [];
        const stop = e.on('ping', (n) => seen.push(n));
        e.emit('ping', 1);
        stop();
        e.emit('ping', 2);
        expect(seen).toEqual([1]);
    });

    it('once fires a single time', () => {
        const e = new GodEmitter<Events>();
        const handler = vi.fn();
        e.once('pong', handler);
        e.emit('pong', 'a');
        e.emit('pong', 'b');
        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith('a');
    });

    it('a handler may unsubscribe itself while being called', () => {
        const e = new GodEmitter<Events>();
        const calls: string[] = [];
        const first = () => { calls.push('first'); e.off('ping', first); };
        e.on('ping', first);
        e.on('ping', () => calls.push('second'));
        e.emit('ping', 0);
        e.emit('ping', 0);
        expect(calls).toEqual(['first', 'second', 'second']);
    });

    it('one failing handler does not stop the others; the error is reported', () => {
        const errors: unknown[] = [];
        const e = new GodEmitter<Events>((err) => errors.push(err));
        const ok = vi.fn();
        e.on('ping', () => { throw new Error('boom'); });
        e.on('ping', ok);
        e.emit('ping', 1);
        expect(ok).toHaveBeenCalled();
        expect(errors).toHaveLength(1);
    });

    it('works with RxJS fromEvent, which uses on/off', () => {
        const e = new GodEmitter<Events>();
        const seen: number[] = [];
        const sub = fromEvent(e, 'ping').subscribe((n) => seen.push(n as number));
        expect(e.listenerCount('ping')).toBe(1);
        e.emit('ping', 5);
        sub.unsubscribe();
        expect(e.listenerCount('ping')).toBe(0);
        e.emit('ping', 6);
        expect(seen).toEqual([5]);
    });
});

describe('GodApi in the world', () => {
    it('hears `tick` once per tick, after the tick has run', () => {
        const world = bumpyWorld();
        const ticks: number[] = [];
        world.god(PLAYER).on('tick', ({ tick }) => ticks.push(tick));
        for (let i = 0; i < 3; i++) world.step();
        expect(ticks).toEqual([1, 2, 3]);
    });

    it('can be driven with RxJS, counting time in ticks', () => {
        const world = bumpyWorld();
        const god = world.god(RIVAL);
        const seen: number[] = [];
        fromEvent(god, 'tick').pipe(
            map((e) => (e as { tick: number }).tick),
            filter((t) => t % 10 === 0), // once a second
            take(3),
            toArray(),
        ).subscribe((ticks) => seen.push(...ticks));
        for (let i = 0; i < 40; i++) world.step();
        expect(seen).toEqual([10, 20, 30]);
    });

    it('acts like the player: edits cost the god\'s own mana', () => {
        const world = bumpyWorld();
        const god = world.god(RIVAL);
        const before = world.heightmap.get(8, 8);
        god.on('tick', () => god.raise(8, 8));
        world.step();
        expect(world.heightmap.get(8, 8)).toBe(before + 1);
        expect(world.tribes[RIVAL].mana).toBeLessThan(STARTING_MANA);
        expect(world.tribes[PLAYER].mana).toBe(STARTING_MANA);
    });

    it(`allows ${ACTIONS_PER_TICK} actions per tick`, () => {
        const world = bumpyWorld();
        world.mana = 500; // plenty: this is about the action budget, not mana
        const god = world.god(PLAYER);
        const results: boolean[] = [];
        god.on('tick', () => {
            for (let i = 0; i < ACTIONS_PER_TICK + 2; i++) results.push(god.raise(3 + i, 3).ok);
        });
        world.step();
        expect(results).toEqual([...Array(ACTIONS_PER_TICK).fill(true), false, false]);
        results.length = 0;
        world.step(); // the budget refills every tick
        expect(results.filter(Boolean)).toHaveLength(ACTIONS_PER_TICK);
    });

    it('says why an action was refused', () => {
        const world = bumpyWorld();
        const god = world.god(PLAYER);
        world.mana = 0;
        expect(god.raise(8, 8)).toEqual({ ok: false, cost: 0, reason: 'mana' });
        expect(god.raise(-1, 3)).toEqual({ ok: false, cost: 0, reason: 'target' });
        world.mana = 100;
        expect(god.cast('beacon', 0, 0)).toEqual({ ok: false, cost: 0, reason: 'target' });
    });

    it('levelTowards moves a corner one step towards a height', () => {
        const world = bumpyWorld();
        const god = world.god(PLAYER);
        const h = god.heightAt(6, 6);
        god.levelTowards(6, 6, h + 3);
        expect(god.heightAt(6, 6)).toBe(h + 1);
        expect(god.levelTowards(6, 6, h + 1)).toEqual({ ok: true, cost: 0 });
    });

    it('views are copies: changing them changes nothing in the game', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 5, 5, 4, PLAYER));
        const god = world.god(PLAYER);
        const [w] = god.myWalkers();
        w.strength = 999;
        expect(world.walkers[0].strength).toBe(4);
        expect(god.enemyBuildings()).toEqual([]);
    });

    it('only shows its own walkers and buildings as "mine"', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 5, 5, 1, PLAYER), new Walker(2, 9, 9, 1, RIVAL));
        expect(world.god(PLAYER).myWalkers().map((w) => w.id)).toEqual([1]);
        expect(world.god(RIVAL).myWalkers().map((w) => w.id)).toEqual([2]);
    });

    it('announces raids on its buildings with buildingAttacked and buildingLost', () => {
        const map = new Heightmap(16);
        for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8]]) map.raise(x, y);
        const world = new World(map, 1, TWO_HUMANS);
        world.walkers.push(new Walker(1, 7, 7, 2, PLAYER));
        world.step(); // a player hut at (7,7)

        const god = world.god(PLAYER);
        const attacked = vi.fn();
        const lost = vi.fn();
        god.on('buildingAttacked', attacked);
        god.on('buildingLost', lost);

        world.walkers.push(new Walker(2, 7, 7, 1, RIVAL)); // too weak: repelled
        world.step();
        expect(attacked).toHaveBeenLastCalledWith({ tx: 7, ty: 7, result: 'repelled', attacker: RIVAL });
        expect(lost).not.toHaveBeenCalled();

        world.walkers.push(new Walker(3, 7, 7, 9, RIVAL)); // strong: captured
        world.step();
        expect(lost).toHaveBeenCalledWith({ tx: 7, ty: 7, result: 'captured', attacker: RIVAL });
    });

    it(`announces a walker once it has been homeless for ${HOMELESS_NOTICE_TICKS} ticks`, () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 5, 5, 20, PLAYER));
        const homeless = vi.fn();
        world.god(PLAYER).on('walkerHomeless', homeless);
        for (let i = 0; i < HOMELESS_NOTICE_TICKS + 20; i++) world.step();
        expect(homeless).toHaveBeenCalledTimes(1);
        expect(homeless.mock.calls[0][0]).toMatchObject({ id: 1, tribe: PLAYER });
    });

    it('hears `drown` for each person a walker loses to the sea, and sees it drowning', () => {
        const world = bumpyWorld();
        const walker = new Walker(1, 7, 7, 3, PLAYER);
        world.walkers.push(walker);
        // Sink tile (7,7) and all around it, so it can't wade out.
        for (let y = 6; y <= 9; y++) for (let x = 6; x <= 9; x++) while (world.heightmap.lower(x, y));
        const god = world.god(PLAYER);
        const drown = vi.fn();
        god.on('drown', drown);
        for (let i = 0; i < DROWN_LOSS_TICKS; i++) world.step();
        expect(drown).toHaveBeenCalledTimes(1);
        expect(drown.mock.calls[0][0]).toEqual({ x: 7.5, y: 7.5, tribe: PLAYER });
        expect(god.myWalkers()[0]).toMatchObject({ strength: 2, drowningTicks: DROWN_LOSS_TICKS });
    });

    it('hears the tick\'s events before `tick`', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 5, 5, 3, PLAYER), new Walker(2, 5, 5, 1, RIVAL));
        const order: string[] = [];
        const god = world.god(PLAYER);
        god.on('fight', () => order.push('fight'));
        god.on('tick', () => order.push('tick'));
        world.step();
        expect(order).toEqual(['fight', 'tick']);
    });

    it('log keeps lines tagged with the tick', () => {
        const world = bumpyWorld();
        const god = world.god(PLAYER);
        god.on('tick', ({ tick }) => god.log('hello', tick));
        world.step();
        expect(god.logs).toEqual(['[1] hello 1']);
    });
});

describe('event delivery', () => {
    it('every god hears every event exactly once, including those made by later gods and between ticks', () => {
        const world = bumpyWorld();
        const heardByPlayer: string[] = [];
        const heardByRival: string[] = [];
        world.god(PLAYER).on('terraform', (e) => heardByPlayer.push(`${e.tribe}@${e.x},${e.y}`));
        world.god(RIVAL).on('terraform', (e) => heardByRival.push(`${e.tribe}@${e.x},${e.y}`));
        // The rival acts during its own dispatch, after the player's god has been told.
        world.god(RIVAL).once('tick', () => world.god(RIVAL).raise(5, 5));
        world.step();
        // The player edits between ticks.
        world.terraform(9, 9, 'raise', PLAYER);
        world.step();
        world.step();
        expect(heardByPlayer).toEqual([`${RIVAL}@5,5`, `${PLAYER}@9,9`]);
        expect(heardByRival).toEqual([`${RIVAL}@5,5`, `${PLAYER}@9,9`]);
    });
});

describe('GodApi beacon', () => {
    it('shows your beacon and takes it down for free, as an action', () => {
        const world = bumpyWorld();
        const god = world.god(PLAYER);
        god.beginTick();
        expect(god.beacon).toBeNull();
        expect(god.removeBeacon()).toEqual({ ok: false, cost: 0, reason: 'target' });
        god.cast('beacon', 5, 6);
        const shown = god.beacon!;
        expect(shown).toEqual({ tx: 5, ty: 6 });
        shown.tx = 9; // a copy
        expect(world.tribes[PLAYER].beacon).toEqual({ tx: 5, ty: 6 });
        expect(god.removeBeacon()).toEqual({ ok: true, cost: 0 });
        expect(god.beacon).toBeNull();
        expect(god.removeBeacon()).toMatchObject({ ok: false, reason: 'budget' }); // a fourth action this tick
    });
});

describe('GodApi orders', () => {
    it('orders your own walkers to a tile, charging ORDER_COST, and shows it in myWalkers', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 3, 3), new Walker(2, 4, 4, 1, RIVAL));
        const god = world.god(PLAYER);
        god.beginTick();
        const [mine] = god.myWalkers();
        expect(mine.ordered).toBe(false);
        expect(god.order(mine, 12, 12)).toEqual({ ok: true, cost: ORDER_COST });
        expect(world.mana).toBe(STARTING_MANA - ORDER_COST);
        expect(god.myWalkers()[0]).toMatchObject({ ordered: true, seeking: { tx: 12, ty: 12 } });
        expect(god.order(2, 12, 12)).toEqual({ ok: false, cost: 0, reason: 'target' }); // the rival's walker
        expect(god.dismiss(1)).toEqual({ ok: true, cost: 0 });
        expect(god.myWalkers()[0].ordered).toBe(false);
    });

    it('counts orders against the action budget and refuses nonsense targets', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 3, 3));
        const god = world.god(PLAYER);
        god.beginTick();
        expect(god.order(1, 5.5, 5)).toMatchObject({ ok: false, reason: 'target' });
        expect(god.order(null as never, 5, 5)).toMatchObject({ ok: false, reason: 'target' });
        expect(god.order(1, '5' as never, 5)).toMatchObject({ ok: false, reason: 'target' });
        expect(god.order(1, 5, 5)).toMatchObject({ ok: false, reason: 'budget' });
        expect(world.walkers[0].isOrdered).toBe(false);
    });
});
