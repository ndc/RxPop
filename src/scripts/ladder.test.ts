// The persona ladder, play-tested: each rival plays the one below it, script
// against script, on the same islands, from both sides. The scripts run in
// the test's own process here because they are our own built-in personas;
// player scripts only ever run in the browser's sandbox.
import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import { MAP_KINDS, type MapKind, generateMap } from '../sim/mapgen';
import { World } from '../sim/world';
import { findStartPositions } from '../sim/startPositions';
import { type TribeId } from '../sim/tribe';
import { startScripts } from '../script/host';
import { PERSONAS } from '.';

const ISLANDS = 20;       // seeds 1..ISLANDS, 48×48 like a normal game
const TICKS = 3000;       // 5 minutes of game time
const STARTING_WALKERS = 10;

/** People a tribe has: in its buildings and walking about. */
function people(world: World, tribe: TribeId): number {
    return world.buildings.filter((b) => b.tribe === tribe).reduce((n, b) => n + b.population, 0)
        + world.walkers.filter((w) => w.tribe === tribe).length;
}

/** A game of `first` (tribe 0) against `second` (tribe 1), set up and ready to step. */
function setUp(first: string, second: string, seed: number, kind: MapKind = 'continent'): World {
    const world = new World(generateMap(kind, 48, seed), seed, [{ kind: 'ai', persona: first }, { kind: 'ai', persona: second }]);
    const [a, b] = findStartPositions(world.heightmap)!;
    world.spawnWalkersNear(STARTING_WALKERS, 0, a.tx, a.ty);
    world.spawnWalkersNear(STARTING_WALKERS, 1, b.tx, b.ty);
    startScripts(world, rx);
    return world;
}

/** People each side has after a game of `first` (tribe 0) against `second` (tribe 1). */
function play(first: string, second: string, seed: number): [number, number] {
    const world = setUp(first, second, seed);
    for (let i = 0; i < TICKS; i++) world.step();
    return [people(world, 0), people(world, 1)];
}

/** Every island, from both sides: games the harder persona won, and its total lead in people. */
function match(easier: string, harder: string): { wins: number; games: number; lead: number } {
    let wins = 0;
    let lead = 0;
    for (let seed = 1; seed <= ISLANDS; seed++) {
        const [e1, h1] = play(easier, harder, seed);
        const [h2, e2] = play(harder, easier, seed);
        wins += (h1 > e1 ? 1 : 0) + (h2 > e2 ? 1 : 0);
        lead += h1 - e1 + h2 - e2;
    }
    return { wins, games: 2 * ISLANDS, lead };
}

// About a minute, so it only runs with `npm run playtest` (vitest --mode playtest).
describe.runIf(import.meta.env.MODE === 'playtest')('the persona ladder', () => {
    const pairs = PERSONAS.slice(1).map((harder, i) => [PERSONAS[i].name, harder.name] as const);

    it.each(pairs)('%s is beaten by %s over the islands', (easier, harder) => {
        const { wins, games, lead } = match(easier, harder);
        // Above the builder the tiers are close: the harder one leads in total
        // people, but wins only a little over half the games.
        expect(lead, `${harder} vs ${easier}: ${wins}/${games} games`).toBeGreaterThan(0);
        expect(wins).toBeGreaterThanOrEqual(games / 2);
    }, 120_000);

    it('the hermit is clearly the easiest', () => {
        expect(match('hermit', 'builder').wins).toBeGreaterThanOrEqual(30);
    }, 120_000);

    // Every land shape links the two start islands, so the rivals always meet.
    it.each(MAP_KINDS)('the rivals come to blows on a %s map', (kind) => {
        for (let seed = 1; seed <= 4; seed++) {
            const world = setUp('builder', 'raider', seed, kind);
            let met = false;
            for (let i = 0; i < TICKS && !met; i++) {
                world.step();
                met = world.events.some((e) => e.kind === 'fight' || e.kind === 'raid');
            }
            expect(met, `${kind} seed ${seed}`).toBe(true);
        }
    }, 120_000);
});
