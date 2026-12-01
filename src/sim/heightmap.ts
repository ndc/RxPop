/**
 * Terrain as a grid of integer corner heights.
 *
 * A map of `size × size` tiles has `(size + 1) × (size + 1)` corners.
 * Height 0 is sea level. Invariant: any two neighbouring corners (including
 * diagonals) differ by at most 1, so raising a corner pushes up a square
 * "pyramid" around it and lowering digs a matching pit.
 */

const NEIGHBOURS: ReadonlyArray<readonly [number, number]> = [
    [-1, -1], [0, -1], [1, -1],
    [-1, 0],           [1, 0],
    [-1, 1],  [0, 1],  [1, 1],
];

export const DEFAULT_MAX_HEIGHT = 8;

export class Heightmap {
    /** Number of tiles along each side. */
    readonly size: number;
    /** Number of corners along each side (`size + 1`). */
    readonly corners: number;
    readonly maxHeight: number;
    private readonly heights: Uint8Array;
    /** Goes up by one on every change, so views can tell when to redraw. */
    private changes = 0;

    constructor(size: number, maxHeight = DEFAULT_MAX_HEIGHT) {
        if (!Number.isInteger(size) || size < 1) {
            throw new RangeError(`size must be a positive integer, got ${size}`);
        }
        this.size = size;
        this.corners = size + 1;
        this.maxHeight = maxHeight;
        this.heights = new Uint8Array(this.corners * this.corners);
    }

    inBounds(x: number, y: number): boolean {
        return x >= 0 && y >= 0 && x < this.corners && y < this.corners;
    }

    get(x: number, y: number): number {
        this.assertInBounds(x, y);
        return this.heights[y * this.corners + x];
    }

    /**
     * Lower every corner above sea level by one step: the sea rises. The slope
     * rule still holds (neighbours stay within one step). Returns corners changed.
     */
    lowerAll(): number {
        let changed = 0;
        for (let i = 0; i < this.heights.length; i++) {
            if (this.heights[i] > 0) {
                this.heights[i]--;
                changed++;
            }
        }
        if (changed > 0) this.changes++;
        return changed;
    }

    /** All corner heights, row by row (for saving). */
    toArray(): number[] {
        return Array.from(this.heights);
    }

    /** A heightmap with the given corner heights (as returned by `toArray`). */
    static fromArray(size: number, maxHeight: number, heights: readonly number[]): Heightmap {
        const map = new Heightmap(size, maxHeight);
        if (heights.length !== map.heights.length) {
            throw new RangeError(`expected ${map.heights.length} heights for size ${size}, got ${heights.length}`);
        }
        map.heights.set(heights);
        return map;
    }

    /** Replace every corner height (as returned by `toArray`), e.g. to resync with an online server. */
    load(heights: readonly number[]): void {
        if (heights.length !== this.heights.length) {
            throw new RangeError(`expected ${this.heights.length} heights for size ${this.size}, got ${heights.length}`);
        }
        this.heights.set(heights);
        this.changes++;
    }

    /** An independent copy, e.g. to try an edit and see what it would cost. */
    clone(): Heightmap {
        const copy = new Heightmap(this.size, this.maxHeight);
        copy.heights.set(this.heights);
        return copy;
    }

    /**
     * Raise one corner by 1, pushing neighbours up as needed.
     * Returns how many corners changed (0 if already at the top).
     */
    raise(x: number, y: number): number {
        this.assertInBounds(x, y);
        const h = this.get(x, y);
        if (h >= this.maxHeight) return 0;
        this.set(x, y, h + 1);
        return this.propagate(x, y, (centre, n) => (n < centre - 1 ? centre - 1 : n));
    }

    /**
     * Lower one corner by 1, pulling neighbours down as needed.
     * Returns how many corners changed (0 if already at sea level).
     */
    lower(x: number, y: number): number {
        this.assertInBounds(x, y);
        const h = this.get(x, y);
        if (h <= 0) return 0;
        this.set(x, y, h - 1);
        return this.propagate(x, y, (centre, n) => (n > centre + 1 ? centre + 1 : n));
    }

    /**
     * Breadth-first walk outward from a changed corner. `fix` returns the height a
     * neighbour must take to satisfy the slope rule against the corner just visited.
     * Returns the number of corners changed, including the starting one. (A corner
     * moves by exactly one step at most, so none is changed or queued twice.)
     */
    private propagate(x: number, y: number, fix: (centre: number, neighbour: number) => number): number {
        const queue: number[] = [x, y];
        for (let i = 0; i < queue.length; i += 2) {
            const cx = queue[i];
            const cy = queue[i + 1];
            const centre = this.get(cx, cy);
            for (const [dx, dy] of NEIGHBOURS) {
                const nx = cx + dx;
                const ny = cy + dy;
                if (!this.inBounds(nx, ny)) continue;
                const current = this.get(nx, ny);
                const wanted = fix(centre, current);
                if (wanted !== current) {
                    this.set(nx, ny, wanted);
                    queue.push(nx, ny);
                }
            }
        }
        return queue.length / 2;
    }

    /** A number that changes whenever any corner height changes. */
    get version(): number {
        return this.changes;
    }

    private set(x: number, y: number, h: number): void {
        this.changes++;
        this.heights[y * this.corners + x] = h;
    }

    private assertInBounds(x: number, y: number): void {
        if (!this.inBounds(x, y)) {
            throw new RangeError(`corner (${x}, ${y}) is outside a ${this.corners}×${this.corners} grid`);
        }
    }
}

/** Small, fast, seedable PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
    const rng = new SeededRandom(seed);
    return () => rng.next();
}

/**
 * The same generator as an object whose state can be read and restored, so a
 * saved game continues with exactly the random numbers it would have had.
 */
export class SeededRandom {
    /** The whole state: a 32-bit unsigned integer. */
    state: number;

    constructor(seed: number) {
        this.state = seed >>> 0;
    }

    /** A random number in [0, 1). */
    next(): number {
        this.state = (this.state + 0x6d2b79f5) >>> 0;
        let t = this.state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
}

/**
 * Build a starting map: random raises scattered around the centre.
 * The border corners always stay at sea level, so the land is an island.
 */
export function generateIsland(size: number, seed: number, maxHeight = DEFAULT_MAX_HEIGHT): Heightmap {
    const map = new Heightmap(size, maxHeight);
    const rand = mulberry32(seed);
    const centre = size / 2;
    const radius = size * 0.35;
    const raises = size * size * 0.3;

    for (let i = 0; i < raises; i++) {
        const angle = rand() * Math.PI * 2;
        const dist = Math.sqrt(rand()) * radius;
        const x = Math.round(centre + Math.cos(angle) * dist);
        const y = Math.round(centre + Math.sin(angle) * dist);
        if (!map.inBounds(x, y)) continue;
        // A corner at height h spreads its slope h - 1 corners outward. Only raise
        // if that slope still ends before the border, so the edge stays at 0.
        const edgeDist = Math.min(x, y, size - x, size - y);
        if (map.get(x, y) + 1 < edgeDist) map.raise(x, y);
    }
    return map;
}
