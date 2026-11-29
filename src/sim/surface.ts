import type { Heightmap } from './heightmap';

/**
 * Each tile is drawn as two triangles. Corners are named
 *
 *     a ── b        a = (tx, ty)      b = (tx+1, ty)
 *     │    │        d = (tx, ty+1)    c = (tx+1, ty+1)
 *     d ── c
 *
 * The tile is split along whichever diagonal has the smaller height difference,
 * so a single raised corner forms a clean peak instead of a fold. The renderer
 * and `surfaceHeight` both use this rule so they always agree.
 */
export function splitsAlongAC(a: number, b: number, c: number, d: number): boolean {
    return Math.abs(a - c) <= Math.abs(b - d);
}

/**
 * Height of the drawn land surface at a point in tile coordinates, in height
 * steps (multiply by the renderer's height scale for world units). Points
 * outside the map are clamped to its edge.
 */
export function surfaceHeight(map: Heightmap, x: number, y: number): number {
    const cx = Math.min(Math.max(x, 0), map.size);
    const cy = Math.min(Math.max(y, 0), map.size);
    const tx = Math.min(Math.floor(cx), map.size - 1);
    const ty = Math.min(Math.floor(cy), map.size - 1);
    const fx = cx - tx;
    const fy = cy - ty;

    const a = map.get(tx, ty);
    const b = map.get(tx + 1, ty);
    const c = map.get(tx + 1, ty + 1);
    const d = map.get(tx, ty + 1);

    if (splitsAlongAC(a, b, c, d)) {
        return fx >= fy
            ? a + fx * (b - a) + fy * (c - b) // triangle a-c-b
            : a + fy * (d - a) + fx * (c - d); // triangle a-d-c
    }
    return fx + fy <= 1
        ? a + fx * (b - a) + fy * (d - a) // triangle a-b-d
        : c + (1 - fx) * (d - c) + (1 - fy) * (b - c); // triangle b-c-d
}
