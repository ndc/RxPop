import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland } from './heightmap';
import { Walker } from './walker';
import { World } from './world';
import { FIGHT_DISTANCE, fight, resolveWalkerFights } from './combat';
import { type Controller, PLAYER, RIVAL } from './tribe';

const TWO_HUMANS: Controller[] = [{ kind: 'human' }, { kind: 'human' }];

/** A walker of `tribe` with `strength` people at an exact position. */
function walkerAt(id: number, x: number, y: number, strength: number, tribe = PLAYER): Walker {
    const w = new Walker(id, Math.floor(x), Math.floor(y), strength, tribe);
    w.x = w.prevX = x;
    w.y = w.prevY = y;
    return w;
}

describe('fight', () => {
    it('the stronger walker survives, weakened by the loser\'s strength', () => {
        const a = walkerAt(1, 5.5, 5.5, 7, PLAYER);
        const b = walkerAt(2, 5.5, 5.5, 3, RIVAL);
        fight(a, b);
        expect([a.strength, b.strength]).toEqual([4, 0]);
    });

    it('equally strong walkers wipe each other out', () => {
        const a = walkerAt(1, 5.5, 5.5, 4, PLAYER);
        const b = walkerAt(2, 5.5, 5.5, 4, RIVAL);
        fight(a, b);
        expect([a.strength, b.strength]).toEqual([0, 0]);
    });
});

describe('resolveWalkerFights', () => {
    it('enemies that meet fight and the dead are removed', () => {
        const a = walkerAt(1, 5.5, 5.5, 5, PLAYER);
        const b = walkerAt(2, 5.6, 5.5, 2, RIVAL);
        const survivors = resolveWalkerFights([a, b], 16);
        expect(survivors).toEqual([a]);
        expect(a.strength).toBe(3);
    });

    it('walkers of the same tribe never fight', () => {
        const a = walkerAt(1, 5.5, 5.5, 5, PLAYER);
        const b = walkerAt(2, 5.5, 5.5, 2, PLAYER);
        expect(resolveWalkerFights([a, b], 16)).toEqual([a, b]);
        expect([a.strength, b.strength]).toEqual([5, 2]);
    });

    it('enemies further apart than FIGHT_DISTANCE leave each other alone', () => {
        const a = walkerAt(1, 5.5, 5.5, 5, PLAYER);
        const b = walkerAt(2, 5.5 + FIGHT_DISTANCE + 0.01, 5.5, 2, RIVAL);
        expect(resolveWalkerFights([a, b], 16)).toHaveLength(2);
    });

    it('enemies on neighbouring tiles fight when close enough', () => {
        const a = walkerAt(1, 5.9, 5.5, 5, PLAYER); // tile (5,5)
        const b = walkerAt(2, 6.1, 5.5, 2, RIVAL); // tile (6,5)
        expect(resolveWalkerFights([a, b], 16)).toEqual([a]);
    });

    it('a strong walker can beat several weaker enemies in turn', () => {
        const hero = walkerAt(1, 5.5, 5.5, 10, PLAYER);
        const foes = [2, 3, 4].map((id) => walkerAt(id, 5.5, 5.6, 3, RIVAL));
        const survivors = resolveWalkerFights([hero, ...foes], 16);
        expect(survivors).toEqual([hero]);
        expect(hero.strength).toBe(1);
    });

    it('each fight costs both sides the loser\'s strength', () => {
        const walkers = [
            walkerAt(1, 3.5, 3.5, 6, PLAYER), walkerAt(2, 3.6, 3.5, 4, RIVAL),
            walkerAt(3, 9.5, 9.5, 2, PLAYER), walkerAt(4, 9.5, 9.6, 5, RIVAL),
        ];
        const total = (ws: Walker[]) => ws.reduce((s, w) => s + w.strength, 0);
        const before = total(walkers);
        const survivors = resolveWalkerFights(walkers, 16);
        expect(total(survivors)).toBe(before - 2 * 4 - 2 * 2);
    });
});

describe('fights in the world', () => {
    /** Bumpy land: all land, none flat, so walkers can't settle. */
    function bumpyWorld(): World {
        const map = new Heightmap(12);
        for (let y = 1; y <= 11; y++) for (let x = 1; x <= 11; x++) map.raise(x, y);
        for (let y = 2; y < 11; y++) for (let x = 2; x < 11; x++) if ((x + y) % 2 === 0) map.raise(x, y);
        return new World(map, 1, TWO_HUMANS);
    }

    it('happen during a tick when enemies meet', () => {
        const world = bumpyWorld();
        world.walkers.push(new Walker(1, 5, 5, 6, PLAYER), new Walker(2, 5, 5, 2, RIVAL));
        world.step();
        expect(world.walkers).toHaveLength(1);
        expect(world.walkers[0].tribe).toBe(PLAYER);
        expect(world.walkers[0].strength).toBe(4);
    });

    it('never leave enemy walkers within fighting distance after a tick', () => {
        const world = new World(generateIsland(32, 4), 4, TWO_HUMANS);
        world.spawnWalkers(30, PLAYER);
        world.spawnWalkers(30, RIVAL);
        for (let tick = 0; tick < 600; tick++) {
            world.step();
            // Walkers released by buildings appear after the fights; they fight next tick.
            const old = world.walkers.filter((w) => w.homelessTicks > 0);
            for (const a of old) {
                for (const b of old) {
                    if (a.tribe !== b.tribe) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(FIGHT_DISTANCE);
                }
            }
        }
    });
});

describe('raiding buildings', () => {
    /** Flat tiles in [x0..x1-1] × [y0..y1-1] at height 1 on a 16-tile map. */
    function flatArea(x0: number, y0: number, x1: number, y1: number): World {
        const map = new Heightmap(16);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) map.raise(x, y);
        return new World(map, 1, TWO_HUMANS);
    }

    /** A player building founded at (tx, ty) holding `people`. */
    function playerBuilding(world: World, tx: number, ty: number, people: number) {
        world.walkers.push(new Walker(1, tx, ty, people, PLAYER));
        world.step();
        const b = world.buildings[0];
        expect(b.tribe).toBe(PLAYER);
        return b;
    }

    it('a stronger attacker captures the building and moves in', () => {
        const world = flatArea(7, 7, 8, 8); // a lone flat tile: a hut at (7,7)
        const hut = playerBuilding(world, 7, 7, 3);
        world.walkers.push(new Walker(2, 7, 7, 10, RIVAL));
        world.step();
        expect(world.buildings).toEqual([hut]);
        expect(hut.tribe).toBe(RIVAL);
        // 7 survivors moved in; a hut holds 4, so the overflow walks straight out again.
        expect(world.populationOf(RIVAL)).toBe(7);
        expect(hut.population).toBeLessThanOrEqual(hut.capacity);
        expect(world.populationOf(PLAYER)).toBe(0);
        expect(world.claimAt(7, 7)).toBe(hut.id);
    });

    it('a weaker attacker dies and the building loses that many people', () => {
        const world = flatArea(7, 7, 8, 8);
        const hut = playerBuilding(world, 7, 7, 3);
        world.walkers.push(new Walker(2, 7, 7, 2, RIVAL));
        world.step();
        expect(hut.tribe).toBe(PLAYER);
        expect(hut.population).toBe(1);
        expect(world.populationOf(RIVAL)).toBe(0);
    });

    it('an equal attack leaves the building empty, and it is gone', () => {
        const world = flatArea(7, 7, 8, 8);
        playerBuilding(world, 7, 7, 3);
        world.walkers.push(new Walker(2, 7, 7, 3, RIVAL));
        world.step();
        expect(world.buildings).toHaveLength(0);
        expect(world.claimAt(7, 7)).toBe(0);
        expect(world.population).toBe(0);
    });

    it('entering any claimed tile attacks, not just the building\'s own tile', () => {
        const world = flatArea(4, 4, 11, 11); // big flat area: a castle at (7,7) claiming 5..9
        const castle = playerBuilding(world, 7, 7, 2);
        expect(world.claimAt(9, 9)).toBe(castle.id);
        world.walkers.push(new Walker(2, 9, 9, 5, RIVAL));
        world.step();
        expect(castle.tribe).toBe(RIVAL);
    });

    it('walkers never attack their own tribe\'s buildings', () => {
        const world = flatArea(7, 7, 8, 8);
        const hut = playerBuilding(world, 7, 7, 3);
        world.walkers.push(new Walker(2, 7, 7, 10, PLAYER));
        world.step();
        expect(hut.population).toBe(3);
        expect(world.walkers).toHaveLength(1);
    });

    it('a captured building grows and sends out walkers for its new tribe', () => {
        const world = flatArea(7, 7, 8, 8);
        const hut = playerBuilding(world, 7, 7, 1);
        world.walkers.push(new Walker(2, 7, 7, 2, RIVAL));
        world.step();
        expect(hut.tribe).toBe(RIVAL);
        while (world.walkers.length === 0) world.step();
        for (const w of world.walkers) expect(w.tribe).toBe(RIVAL);
    });
});
