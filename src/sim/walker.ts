import type { Heightmap } from './heightmap';
import { PLAYER, type TribeId } from './tribe';
import type { WalkerSnapshot } from './snapshot';

/** Mana a god pays to order one walker to a tile (see World.orderWalker). */
export const ORDER_COST = 5;

/** Ticks a walker can go without a home before losing one of its people (10 ticks = 1 s). */
export const WALKER_FADE_TICKS = 150;

/**
 * Ticks a walker can stand in the sea before losing one of its people. Much
 * faster than WALKER_FADE_TICKS, but a strong walker holds out long enough for
 * its god to raise the land under it.
 */
export const DROWN_LOSS_TICKS = 5;

/** Tiles per tick. At 10 ticks/s that is one tile per second. */
export const WALK_SPEED = 0.1;
/** Chance, on reaching a tile, of keeping the same heading if that's possible. */
const KEEP_HEADING_CHANCE = 0.6;
/** Chance, on reaching a tile, of standing still for a moment. */
const PAUSE_CHANCE = 0.15;
const MAX_PAUSE_TICKS = 20;

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
    [-1, -1], [0, -1], [1, -1],
    [-1, 0],           [1, 0],
    [-1, 1],  [0, 1],  [1, 1],
];

/** A tile is land when all four of its corners are above sea level. */
export function isLandTile(map: Heightmap, tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= map.size || ty >= map.size) return false;
    return map.get(tx, ty) > 0
        && map.get(tx + 1, ty) > 0
        && map.get(tx, ty + 1) > 0
        && map.get(tx + 1, ty + 1) > 0;
}

/**
 * Whether a walker may step from tile (tx, ty) in direction (dx, dy).
 * A diagonal step also needs both side tiles to be land, so a walker never
 * cuts across the corner of a patch of water.
 */
export function canStep(map: Heightmap, tx: number, ty: number, dx: number, dy: number): boolean {
    if (!isLandTile(map, tx + dx, ty + dy)) return false;
    if (dx !== 0 && dy !== 0) {
        return isLandTile(map, tx + dx, ty) && isLandTile(map, tx, ty + dy);
    }
    return true;
}

/**
 * A follower that wanders from tile centre to tile centre.
 * Positions are in tile coordinates: tile (tx, ty) spans [tx, tx+1) × [ty, ty+1),
 * so its centre is (tx + 0.5, ty + 0.5).
 */
export class Walker {
    x: number;
    y: number;
    /** Position at the start of the last tick, for drawing between ticks. */
    prevX: number;
    prevY: number;
    /** Tile the walker is heading to. */
    targetTx: number;
    targetTy: number;
    /** Last step direction, used to keep walking in roughly straight lines. */
    private headingX = 0;
    private headingY = 0;
    private waitTicks = 0;
    /** Ticks left before this walker may settle; lets new walkers move away from home first. */
    settleDelay = 0;
    /** Ticks spent walking without a home; see WALKER_FADE_TICKS. */
    homelessTicks = 0;
    /** Ticks spent standing in the sea; 0 on land. See DROWN_LOSS_TICKS. */
    drowningTicks = 0;
    /** Tile it is heading for (see `seek`), or null while it wanders. */
    private goal: { tx: number; ty: number } | null = null;
    /** Whether `goal` is its god's order (see `order`), which raids and beacons leave alone. */
    private ordered = false;

    constructor(
        readonly id: number,
        tx: number,
        ty: number,
        /** How many people this walker stands for. They all move into the building it founds. */
        public strength = 1,
        readonly tribe: TribeId = PLAYER,
    ) {
        this.x = this.prevX = tx + 0.5;
        this.y = this.prevY = ty + 0.5;
        this.targetTx = tx;
        this.targetTy = ty;
    }

    /** Everything about this walker as plain data (for saving). */
    toSnapshot(): WalkerSnapshot {
        return {
            id: this.id, tribe: this.tribe, strength: this.strength,
            x: this.x, y: this.y, prevX: this.prevX, prevY: this.prevY,
            targetTx: this.targetTx, targetTy: this.targetTy,
            headingX: this.headingX, headingY: this.headingY, waitTicks: this.waitTicks,
            settleDelay: this.settleDelay, homelessTicks: this.homelessTicks,
            drowningTicks: this.drowningTicks,
            goal: this.goal ? { ...this.goal } : null,
            ordered: this.ordered,
        };
    }

    /** A walker exactly as it was when `toSnapshot` was taken. */
    static fromSnapshot(s: WalkerSnapshot): Walker {
        const w = new Walker(s.id, s.targetTx, s.targetTy, s.strength, s.tribe);
        w.x = s.x;
        w.y = s.y;
        w.prevX = s.prevX;
        w.prevY = s.prevY;
        w.headingX = s.headingX;
        w.headingY = s.headingY;
        w.waitTicks = s.waitTicks;
        w.settleDelay = s.settleDelay;
        w.homelessTicks = s.homelessTicks;
        w.drowningTicks = s.drowningTicks ?? 0;
        w.goal = s.goal ? { ...s.goal } : null;
        w.ordered = w.goal !== null && s.ordered === true;
        return w;
    }

    /**
     * Ticks until this walker loses one of its people (see World's
     * removeLostWalkers). At strength 1 that is when it is gone.
     */
    get ticksToNextLoss(): number {
        return WALKER_FADE_TICKS - (this.homelessTicks % WALKER_FADE_TICKS);
    }

    /** Whether this walker is in the sea, losing people (see DROWN_LOSS_TICKS). */
    get isDrowning(): boolean {
        return this.drowningTicks > 0;
    }

    /** Ticks until this drowning walker loses one of its people. */
    get ticksToNextDrownLoss(): number {
        return DROWN_LOSS_TICKS - (this.drowningTicks % DROWN_LOSS_TICKS);
    }

    /** The tile the walker is currently standing on. */
    get tileX(): number { return Math.floor(this.x); }
    get tileY(): number { return Math.floor(this.y); }

    step(map: Heightmap, random: () => number): void {
        this.prevX = this.x;
        this.prevY = this.y;

        // The land may have changed since this target was picked. If the tile
        // ahead is now water, head back to the centre of the tile we're on.
        if (!isLandTile(map, this.targetTx, this.targetTy)) {
            this.targetTx = this.tileX;
            this.targetTy = this.tileY;
            this.headingX = this.headingY = 0;
            this.waitTicks = 0;
        }

        if (this.waitTicks > 0) {
            this.waitTicks--;
            return;
        }

        const goalX = this.targetTx + 0.5;
        const goalY = this.targetTy + 0.5;
        const dx = goalX - this.x;
        const dy = goalY - this.y;
        // Math.sqrt is exact in every JavaScript engine (Math.hypot is not), so online players agree.
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist > WALK_SPEED) {
            this.x += (dx / dist) * WALK_SPEED;
            this.y += (dy / dist) * WALK_SPEED;
            return;
        }

        // Arrived: snap to the centre and decide what to do next.
        this.x = goalX;
        this.y = goalY;
        this.chooseNextTile(map, random);
    }

    /** Head for tile (tx, ty) instead of wandering, until it is reached or `stopSeeking` is called. */
    seek(tx: number, ty: number): void {
        this.goal = { tx, ty };
        this.ordered = false;
    }

    /**
     * Its god's order: head for tile (tx, ty) and don't settle on the way.
     * Raids and beacons leave an ordered walker alone. The order ends when the
     * walker arrives (where it may settle), when no route is left, or with
     * `stopSeeking`.
     */
    order(tx: number, ty: number): void {
        this.goal = { tx, ty };
        this.ordered = true;
    }

    /** Whether the walker is carrying out its god's order. */
    get isOrdered(): boolean {
        return this.ordered;
    }

    stopSeeking(): void {
        this.goal = null;
        this.ordered = false;
    }

    /** The tile this walker is heading for, or null while it wanders. */
    get seeking(): { readonly tx: number; readonly ty: number } | null {
        return this.goal;
    }

    private chooseNextTile(map: Heightmap, random: () => number): void {
        const tx = this.targetTx;
        const ty = this.targetTy;

        if (this.goal && tx === this.goal.tx && ty === this.goal.ty) this.stopSeeking(); // arrived
        if (this.goal && this.stepTowardsGoal(map, random, this.goal)) return;

        if (random() < PAUSE_CHANCE) {
            this.waitTicks = 1 + Math.floor(random() * MAX_PAUSE_TICKS);
            return;
        }

        const keepHeading = (this.headingX !== 0 || this.headingY !== 0)
            && random() < KEEP_HEADING_CHANCE
            && canStep(map, tx, ty, this.headingX, this.headingY);

        let dx = this.headingX;
        let dy = this.headingY;
        if (!keepHeading) {
            const options = DIRECTIONS.filter(([ox, oy]) => canStep(map, tx, ty, ox, oy));
            if (options.length === 0) {
                // Nowhere to go (a one-tile island): stand still and try again later.
                this.headingX = this.headingY = 0;
                this.waitTicks = MAX_PAUSE_TICKS;
                return;
            }
            [dx, dy] = options[Math.floor(random() * options.length)];
        }

        this.headingX = dx;
        this.headingY = dy;
        this.targetTx = tx + dx;
        this.targetTy = ty + dy;
    }

    /**
     * Take the first step of a shortest land route to the goal. Returns false
     * (and forgets the goal) if no route exists, e.g. it is on another island,
     * so the walker goes back to wandering.
     */
    private stepTowardsGoal(map: Heightmap, random: () => number, goal: { tx: number; ty: number }): boolean {
        const step = firstStepTowards(map, this.targetTx, this.targetTy, goal.tx, goal.ty, random);
        if (!step) {
            this.stopSeeking();
            return false;
        }
        const [dx, dy] = step;
        this.headingX = dx;
        this.headingY = dy;
        this.targetTx += dx;
        this.targetTy += dy;
        return true;
    }
}

/**
 * Breadth-first search over land tiles (same moves a walker can make) from the
 * goal outwards until it reaches (fx, fy). Returns the direction of the first
 * step along a shortest route, picking at random among equally short ones, or
 * null if the goal can't be reached.
 */
function firstStepTowards(
    map: Heightmap, fx: number, fy: number, gx: number, gy: number, random: () => number,
): readonly [number, number] | null {
    if (!isLandTile(map, gx, gy)) return null;
    const size = map.size;
    const dist = new Int32Array(size * size).fill(-1);
    const queue = new Int32Array(size * size);
    let head = 0;
    let tail = 0;
    dist[gy * size + gx] = 0;
    queue[tail++] = gy * size + gx;

    const from = fy * size + fx;
    while (head < tail && dist[from] < 0) {
        const i = queue[head++];
        const x = i % size;
        const y = (i - x) / size;
        for (const [dx, dy] of DIRECTIONS) {
            // Moves are symmetric, so stepping back from (x,y) to a neighbour is
            // allowed exactly when the neighbour could step to (x,y).
            if (!canStep(map, x, y, dx, dy)) continue;
            const j = (y + dy) * size + (x + dx);
            if (dist[j] >= 0) continue;
            dist[j] = dist[i] + 1;
            queue[tail++] = j;
        }
    }
    if (dist[from] < 0) return null;
    if (dist[from] === 0) return null; // already there

    const options = DIRECTIONS.filter(([dx, dy]) =>
        canStep(map, fx, fy, dx, dy) && dist[(fy + dy) * size + (fx + dx)] === dist[from] - 1);
    return options[Math.floor(random() * options.length)];
}
