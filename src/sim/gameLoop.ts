/**
 * Fixed-timestep loop: the simulation always advances in equal ticks, however
 * fast or unevenly frames arrive. Each frame feeds in real elapsed time; whole
 * ticks are run and the remainder carries over to the next frame.
 *
 * `alpha` (0..1) says how far we are between the last tick and the next one,
 * so the renderer can draw things part-way along for smooth motion.
 */
export class FixedStepLoop {
    private accumulator = 0;
    /**
     * Game time per real second: 0.5 runs at half speed, 2 at double. Only the
     * rate changes; each tick is identical, so games stay deterministic.
     */
    speed = 1;
    /** While paused no ticks run (and `alpha` holds still). */
    paused = false;
    /** A tick that returned a promise and has not finished yet. */
    private waiting = false;

    /**
     * @param step              runs one simulation tick. If it returns a promise
     *                          (sandboxed scripts still answering), no further
     *                          tick starts until it settles: the game waits
     *                          rather than running ahead of its scripts.
     *                          If it returns false, there was no tick to run
     *                          yet (an online game waiting for its server):
     *                          the loop holds at the end of the last tick.
     * @param tickSeconds       length of one tick (default 0.1 s = 10 ticks/s)
     * @param maxStepsPerFrame  cap on ticks per frame; extra time is dropped so a
     *                          stalled tab slows the game down instead of freezing
     *                          it with a burst of catch-up ticks
     */
    constructor(
        private readonly step: () => unknown,
        readonly tickSeconds = 0.1,
        private readonly maxStepsPerFrame = 5,
    ) {}

    /** Add elapsed real time and run any whole ticks it covers. Returns the number of ticks run. */
    advance(dtSeconds: number): number {
        if (this.paused) return 0;
        this.accumulator += Math.max(0, dtSeconds) * this.speed;
        let ticks = 0;
        while (!this.waiting && this.accumulator >= this.tickSeconds && ticks < this.maxStepsPerFrame) {
            const result = this.step();
            if (result === false) {
                this.accumulator = this.tickSeconds; // alpha stays at 1 until a tick comes
                break;
            }
            this.accumulator -= this.tickSeconds;
            ticks++;
            if (result instanceof Promise) {
                this.waiting = true;
                const done = () => { this.waiting = false; };
                result.then(done, (error: unknown) => { done(); console.error(error); });
            }
        }
        // Time that couldn't be used (too many ticks due, or waiting on a tick)
        // is dropped: the game slows down rather than catching up in a burst.
        if (ticks === this.maxStepsPerFrame || this.waiting) {
            this.accumulator = Math.min(this.accumulator, this.tickSeconds);
        }
        return ticks;
    }

    /** Fraction of the way from the last tick to the next, in [0, 1]. */
    get alpha(): number {
        return Math.min(this.accumulator / this.tickSeconds, 1);
    }
}
