import { describe, expect, it } from 'vitest';
import { FixedStepLoop } from './gameLoop';
import { Heightmap } from './heightmap';
import { World } from './world';

function counter(tickSeconds = 0.1, maxSteps = 5) {
    let ticks = 0;
    const loop = new FixedStepLoop(() => ticks++, tickSeconds, maxSteps);
    return { loop, ticks: () => ticks };
}

describe('FixedStepLoop', () => {
    it('runs one tick per tick length of elapsed time', () => {
        const { loop, ticks } = counter();
        expect(loop.advance(0.35)).toBe(3);
        expect(ticks()).toBe(3);
    });

    it('carries leftover time into later frames', () => {
        const { loop, ticks } = counter();
        for (let i = 0; i < 5; i++) loop.advance(1 / 60); // ~0.083 s: not a whole tick yet
        expect(ticks()).toBe(0);
        for (let i = 0; i < 2; i++) loop.advance(1 / 60); // ~0.117 s in total
        expect(ticks()).toBe(1);
    });

    it('reports how far it is between ticks', () => {
        const { loop } = counter();
        loop.advance(0.125);
        expect(loop.alpha).toBeCloseTo(0.25);
    });

    it('caps ticks per frame and drops the backlog', () => {
        const { loop, ticks } = counter(0.1, 5);
        expect(loop.advance(10)).toBe(5);
        expect(loop.alpha).toBeLessThanOrEqual(1);
        // The dropped time does not come back later as a burst.
        expect(loop.advance(0)).toBeLessThanOrEqual(1);
        expect(ticks()).toBeLessThanOrEqual(6);
    });

    it('ignores negative time', () => {
        const { loop, ticks } = counter();
        loop.advance(-1);
        loop.advance(0.1);
        expect(ticks()).toBe(1);
    });

    it('waits for a tick that returns a promise before starting the next', async () => {
        let ticks = 0;
        let finish = () => {};
        const loop = new FixedStepLoop(() => {
            ticks++;
            return new Promise<void>((resolve) => { finish = resolve; });
        });
        expect(loop.advance(0.35)).toBe(1); // three are due, but the first is still running
        expect(loop.advance(1)).toBe(0);
        expect(loop.alpha).toBeLessThanOrEqual(1); // the waiting time was dropped, not banked
        finish();
        await Promise.resolve();
        expect(loop.advance(0.1)).toBe(1);
        expect(ticks).toBe(2);
    });
});

describe('World', () => {
    it('counts ticks', () => {
        const world = new World(new Heightmap(4), 1);
        world.step();
        world.step();
        expect(world.tick).toBe(2);
    });

    it('gives the same random sequence for the same seed', () => {
        const a = new World(new Heightmap(4), 99);
        const b = new World(new Heightmap(4), 99);
        for (let i = 0; i < 10; i++) expect(a.random()).toBe(b.random());
    });
});

describe('FixedStepLoop speed and pause', () => {
    function counter() {
        let ticks = 0;
        const loop = new FixedStepLoop(() => ticks++);
        return { loop, ticks: () => ticks };
    }

    it('runs faster or slower with speed', () => {
        for (const [speed, expected] of [[0.25, 2], [0.5, 5], [1, 10], [2, 20], [4, 40]] as const) {
            const { loop, ticks } = counter();
            loop.speed = speed;
            for (let i = 0; i < 60; i++) loop.advance(1 / 60); // one real second
            expect(ticks(), `speed ${speed}`).toBeGreaterThanOrEqual(expected - 1);
            expect(ticks(), `speed ${speed}`).toBeLessThanOrEqual(expected);
        }
    });

    it('runs no ticks while paused, and resumes where it left off', () => {
        const { loop, ticks } = counter();
        loop.advance(0.05);
        loop.paused = true;
        loop.advance(5);
        expect(ticks()).toBe(0);
        const alpha = loop.alpha;
        loop.advance(1);
        expect(loop.alpha).toBe(alpha);
        loop.paused = false;
        loop.advance(0.06);
        expect(ticks()).toBe(1);
    });
});

describe('FixedStepLoop with nothing to run yet', () => {
    it('holds at the end of the last tick until the step has a tick to run', () => {
        let available = 0;
        let ran = 0;
        const loop = new FixedStepLoop(() => {
            if (available === 0) return false;
            available--;
            ran++;
            return undefined;
        });
        expect(loop.advance(0.35)).toBe(0);
        expect(loop.alpha).toBe(1);
        available = 2;
        expect(loop.advance(0.1)).toBe(2); // the held tick, then the one just due
        expect(ran).toBe(2);
        expect(loop.advance(0.1)).toBe(0); // none left: hold again
        expect(loop.alpha).toBe(1);
    });
});
