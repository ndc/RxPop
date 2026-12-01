// How big can a map be and still play smoothly? Times a whole AI-vs-AI game
// at each map size, headless. Run with `npm run bench` (vitest --mode bench);
// see docs/performance.md for what the numbers mean and the results so far.
//
// Optional environment overrides:
//   BENCH_SIZES=32,64,128   BENCH_KINDS=continent   BENCH_SEEDS=3   BENCH_TICKS=1500
import { describe, it } from 'vitest';
import * as rx from 'rxjs';
import { type MapKind, generateMap } from '../sim/mapgen';
import { World } from '../sim/world';
import { findStartPositions } from '../sim/startPositions';
import { startScripts } from '../script/host';

// The project has no Node type definitions; this is the one place it needs `process`.
const processEnv = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const env = (name: string): string | undefined => processEnv[name];
const list = (name: string, fallback: string): string[] => (env(name) ?? fallback).split(',').map((s) => s.trim());

const SIZES = list('BENCH_SIZES', '32,48,64,96,128,192,256').map(Number);
const KINDS = list('BENCH_KINDS', 'continent,archipelago') as MapKind[];
const SEEDS = Number(env('BENCH_SEEDS') ?? 3);
const TICKS = Number(env('BENCH_TICKS') ?? 1500);
const STARTING_WALKERS = 10;
/** Two rivals that build and fight, so walkers path-find and terraform. */
const RIVALS = ['builder', 'raider'] as const;
/** How often (in ticks) to time the browser's per-tick snapshot work. */
const SNAPSHOT_EVERY = 25;
/** Stop growing the map once a tick takes this long on average: bigger is hopeless. */
const GIVE_UP_TICK_MS = 250;

/** The budgets in docs/performance.md. */
const BUDGET = { tickAvgMs: 10, tickP95Ms: 30, startupMs: 2000 };

interface Run {
    genMs: number;
    startMs: number;
    ticks: number[];
    lateTicks: number[];
    snapshotMs: number[];
    walkers: number;
    buildings: number;
}

const now = (): number => performance.now();
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
function percentile(xs: number[], p: number): number {
    if (!xs.length) return NaN;
    const sorted = [...xs].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

/**
 * The work the browser does each tick that the in-process scripts here skip
 * (src/script/runner.ts, workerHost.ts, runtime.ts): one snapshot to undo the
 * tick if a script fails, then for each scripted tribe a snapshot posted
 * (structured-cloned) to its worker, where it is rebuilt into a World.
 */
function browserSnapshotWork(world: World, scriptedTribes: number): void {
    world.snapshot();
    for (let i = 0; i < scriptedTribes; i++) {
        World.fromSnapshot(structuredClone(world.snapshot()));
    }
}

function runGame(kind: MapKind, size: number, seed: number): Run | null {
    let t = now();
    const map = generateMap(kind, size, seed);
    const genMs = now() - t;

    t = now();
    const starts = findStartPositions(map);
    const startMs = now() - t;
    if (!starts) return null;

    const world = new World(map, seed, RIVALS.map((persona) => ({ kind: 'ai' as const, persona })));
    world.spawnWalkersNear(STARTING_WALKERS, 0, starts[0].tx, starts[0].ty);
    world.spawnWalkersNear(STARTING_WALKERS, 1, starts[1].tx, starts[1].ty);
    startScripts(world, rx);

    const ticks: number[] = [];
    const snapshotMs: number[] = [];
    for (let i = 0; i < TICKS; i++) {
        t = now();
        world.step();
        ticks.push(now() - t);
        if (i % SNAPSHOT_EVERY === 0) {
            t = now();
            browserSnapshotWork(world, RIVALS.length);
            snapshotMs.push(now() - t);
        }
        // Too slow to be worth finishing: one sample of a hopeless size is enough.
        if (i === 200 && mean(ticks) > GIVE_UP_TICK_MS) break;
    }
    return {
        genMs, startMs, ticks, snapshotMs,
        lateTicks: ticks.slice(Math.floor(TICKS * 2 / 3)),
        walkers: world.walkers.length,
        buildings: world.buildings.length,
    };
}

const fmt = (ms: number): string => (Number.isNaN(ms) ? '—' : ms < 10 ? ms.toFixed(2) : ms.toFixed(0));

describe.runIf(import.meta.env.MODE === 'bench')('map size benchmark', () => {
    it('times a game at each map size', () => {
        const rows: string[] = [];
        for (const kind of KINDS) {
            for (const size of SIZES) {
                const runs = [];
                for (let seed = 1; seed <= SEEDS; seed++) {
                    const run = runGame(kind, size, seed);
                    if (run) runs.push(run);
                }
                if (!runs.length) {
                    rows.push(`| ${kind} | ${size} | no land for two tribes |`);
                    continue;
                }
                const ticks = runs.flatMap((r) => r.ticks);
                const late = runs.flatMap((r) => r.lateTicks);
                const snaps = runs.flatMap((r) => r.snapshotMs);
                const gen = mean(runs.map((r) => r.genMs));
                const start = mean(runs.map((r) => r.startMs));
                // A tick in the browser costs the sim step plus the snapshot work.
                const tickAvg = mean(ticks) + mean(snaps);
                const tickP95 = percentile(late, 0.95) + mean(snaps);
                const ok = tickAvg <= BUDGET.tickAvgMs && tickP95 <= BUDGET.tickP95Ms && gen + start <= BUDGET.startupMs;
                const done = runs.every((r) => r.ticks.length === TICKS) ? '' : ' (gave up)';
                rows.push(`| ${kind} | ${size} | ${fmt(gen)} | ${fmt(start)} | ${fmt(mean(ticks))} | ${fmt(mean(late))} | `
                    + `${fmt(percentile(late, 0.95))} | ${fmt(Math.max(...ticks))} | ${fmt(mean(snaps))} | `
                    + `${fmt(tickAvg)} | ${Math.round(mean(runs.map((r) => r.walkers)))} / `
                    + `${Math.round(mean(runs.map((r) => r.buildings)))} | ${ok ? 'ok' : 'SLOW'}${done} |`);
                console.log(rows[rows.length - 1]);
                if (mean(ticks) > GIVE_UP_TICK_MS) break; // larger sizes of this kind only get worse
            }
        }
        console.log([
            '',
            `Map size benchmark: ${SEEDS} seeds × ${TICKS} ticks, ${RIVALS.join(' vs ')}, times in ms`,
            '| kind | size | gen | start search | tick avg | late tick avg | late tick p95 | tick max | snapshots/tick | browser tick avg | walkers / buildings at end | budget |',
            '|---|---|---|---|---|---|---|---|---|---|---|---|',
            ...rows,
        ].join('\n'));
    }, 60 * 60_000);
});
