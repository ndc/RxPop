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
     * @param step              runs one simulation tick
     * @param tickSeconds       length of one tick (default 0.1 s = 10 ticks/s)
     * @param maxStepsPerFrame  cap on ticks per frame; extra time is dropped so a
     *                          stalled tab slows the game down instead of freezing
     *                          it with a burst of catch-up ticks
     */
    constructor(
        private readonly step: () => void,
        readonly tickSeconds = 0.1,
        private readonly maxStepsPerFrame = 5,
    ) {}

    /** Add elapsed real time and run any whole ticks it covers. Returns the number of ticks run. */
    advance(dtSeconds: number): number {
        this.accumulator += Math.max(0, dtSeconds);
        let ticks = 0;
        while (this.accumulator >= this.tickSeconds && ticks < this.maxStepsPerFrame) {
            this.step();
            this.accumulator -= this.tickSeconds;
            ticks++;
        }
        if (ticks === this.maxStepsPerFrame) {
            this.accumulator = Math.min(this.accumulator, this.tickSeconds);
        }
        return ticks;
    }

    /** Fraction of the way from the last tick to the next, in [0, 1]. */
    get alpha(): number {
        return Math.min(this.accumulator / this.tickSeconds, 1);
    }
}
