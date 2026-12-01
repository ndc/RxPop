// Dev builds only: timings for measuring how big a map can be and still play
// smoothly (docs/performance.md). Read them from the browser console as
// `perf.report()`; `perf.reset()` starts a fresh measurement.

/** How many recent samples of each kind are kept. */
const KEEP = 600;

class Samples {
    private readonly values: number[] = [];

    add(ms: number): void {
        this.values.push(ms);
        if (this.values.length > KEEP) this.values.shift();
    }

    clear(): void {
        this.values.length = 0;
    }

    summary(): { count: number; avg: number; p95: number; max: number } {
        const v = this.values;
        if (!v.length) return { count: 0, avg: 0, p95: 0, max: 0 };
        const sorted = [...v].sort((a, b) => a - b);
        const round = (ms: number): number => Math.round(ms * 100) / 100;
        return {
            count: v.length,
            avg: round(v.reduce((a, b) => a + b, 0) / v.length),
            p95: round(sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))]),
            max: round(sorted[sorted.length - 1]),
        };
    }
}

export class DevPerf {
    /** Time between frames: what the player sees as frame rate. */
    readonly frameGap = new Samples();
    /** Time our own frame code takes (sim ticks, views, render calls). */
    readonly frameWork = new Samples();
    /** Rebuilding the terrain mesh after the land changed. */
    readonly terrainRebuild = new Samples();
    /** A whole tick: simulation, snapshots, and every script's worker answering. */
    readonly tick = new Samples();
    private ticksSince = performance.now();
    private ticks = 0;

    tickDone(ms: number): void {
        this.tick.add(ms);
        this.ticks++;
    }

    reset(): void {
        for (const s of [this.frameGap, this.frameWork, this.terrainRebuild, this.tick]) s.clear();
        this.ticks = 0;
        this.ticksSince = performance.now();
    }

    report() {
        const frameGap = this.frameGap.summary();
        const seconds = (performance.now() - this.ticksSince) / 1000;
        return {
            fps: frameGap.avg ? Math.round(1000 / frameGap.avg) : 0,
            ticksPerSecond: seconds > 0 ? Math.round((this.ticks / seconds) * 10) / 10 : 0,
            frameGap,
            frameWork: this.frameWork.summary(),
            terrainRebuild: this.terrainRebuild.summary(),
            tick: this.tick.summary(),
        };
    }
}

/** The recorder, in dev builds only (null in a production build). */
export const devPerf: DevPerf | null = import.meta.env.DEV ? new DevPerf() : null;
