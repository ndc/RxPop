import type { Heightmap } from './heightmap';
import { PLAYER, type TribeId } from './tribe';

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
function canStep(map: Heightmap, tx: number, ty: number, dx: number, dy: number): boolean {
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
        const dist = Math.hypot(dx, dy);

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

    private chooseNextTile(map: Heightmap, random: () => number): void {
        const tx = this.targetTx;
        const ty = this.targetTy;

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
}
