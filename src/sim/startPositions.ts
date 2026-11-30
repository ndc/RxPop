import type { Heightmap } from './heightmap';
import { landComponents } from './mapgen';

export interface TilePos {
    tx: number;
    ty: number;
}

/** How far in from each end of the island the starting points sit (0..0.5). */
const INSET = 0.2;

/**
 * Two starting tiles at opposite ends of the biggest piece of connected land
 * (so the tribes can always walk to each other, even on an archipelago): find
 * its two tiles farthest apart, then step in from each end a little so neither
 * tribe starts on a thin spit of coast. Returns null if that land has fewer
 * than two tiles.
 */
export function findStartPositions(map: Heightmap): [TilePos, TilePos] | null {
    const [biggest = []] = landComponents(map);
    const land: TilePos[] = biggest
        .sort((i, j) => i - j) // row by row, as before, so ties break the same way
        .map((i) => ({ tx: i % map.size, ty: Math.floor(i / map.size) }));
    if (land.length < 2) return null;

    // Farthest pair. Fine for maps this size (a few thousand land tiles at most).
    let a = land[0];
    let b = land[1];
    let best = -1;
    for (let i = 0; i < land.length; i++) {
        for (let j = i + 1; j < land.length; j++) {
            const d = (land[i].tx - land[j].tx) ** 2 + (land[i].ty - land[j].ty) ** 2;
            if (d > best) {
                best = d;
                a = land[i];
                b = land[j];
            }
        }
    }

    const towards = (from: TilePos, to: TilePos): TilePos => nearestLand(land, {
        tx: from.tx + (to.tx - from.tx) * INSET,
        ty: from.ty + (to.ty - from.ty) * INSET,
    });
    return [towards(a, b), towards(b, a)];
}

function nearestLand(land: TilePos[], p: TilePos): TilePos {
    let best = land[0];
    let bestD = Infinity;
    for (const t of land) {
        const d = (t.tx - p.tx) ** 2 + (t.ty - p.ty) ** 2;
        if (d < bestD) {
            bestD = d;
            best = t;
        }
    }
    return best;
}
