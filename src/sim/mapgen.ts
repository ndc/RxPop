/**
 * Starting maps in several shapes. Every shape keeps the border corners at sea
 * level, and every shape with more than one island joins its two biggest
 * islands with a narrow land bridge, so the two tribes can always walk to
 * each other (see findStartPositions, which starts them on the biggest piece
 * of connected land).
 */

import { DEFAULT_MAX_HEIGHT, Heightmap, generateIsland, mulberry32 } from './heightmap';
import { canStep, isLandTile } from './walker';

export const MAP_KINDS = ['continent', 'archipelago', 'twin', 'lagoon'] as const;
export type MapKind = typeof MAP_KINDS[number];

export const MAP_KIND_LABELS: Readonly<Record<MapKind, string>> = {
    continent: 'Continent',
    archipelago: 'Archipelago',
    twin: 'Twin isles',
    lagoon: 'Lagoon',
};

export function isMapKind(value: unknown): value is MapKind {
    return typeof value === 'string' && (MAP_KINDS as readonly string[]).includes(value);
}

/** Build a starting map of the given shape. The same kind, size and seed always give the same map. */
export function generateMap(kind: MapKind, size: number, seed: number, maxHeight = DEFAULT_MAX_HEIGHT): Heightmap {
    if (kind === 'continent') return generateIsland(size, seed, maxHeight);
    const map = new Heightmap(size, maxHeight);
    const rand = mulberry32(seed);
    const blobs = kind === 'archipelago' ? archipelagoBlobs(size, rand)
        : kind === 'twin' ? twinBlobs(size, rand)
            : lagoonBlobs(size, rand);
    for (const blob of blobs) scatter(map, rand, blob);
    if (kind === 'lagoon') digLagoon(map);
    linkBiggestIslands(map);
    return map;
}

/** A round lump of land: raises scattered around a centre, out to a radius (all in corners). */
interface Blob {
    cx: number;
    cy: number;
    r: number;
}

/** Raises per corner of a blob's area: the same density generateIsland uses. */
const RAISE_DENSITY = 0.78;

/** Scatter raises over a blob, never letting a slope reach the border (as generateIsland does). */
function scatter(map: Heightmap, rand: () => number, blob: Blob): void {
    const raises = Math.PI * blob.r * blob.r * RAISE_DENSITY;
    for (let i = 0; i < raises; i++) {
        const angle = rand() * Math.PI * 2;
        const dist = Math.sqrt(rand()) * blob.r;
        const x = Math.round(blob.cx + Math.cos(angle) * dist);
        const y = Math.round(blob.cy + Math.sin(angle) * dist);
        if (!map.inBounds(x, y)) continue;
        const edgeDist = Math.min(x, y, map.size - x, map.size - y);
        if (map.get(x, y) + 1 < edgeDist) map.raise(x, y);
    }
}

/** 5 to 8 islands of mixed sizes, with open water between each pair. */
function archipelagoBlobs(size: number, rand: () => number): Blob[] {
    const wanted = 5 + Math.floor(rand() * 4);
    const blobs: Blob[] = [];
    for (let attempt = 0; attempt < 300 && blobs.length < wanted; attempt++) {
        const r = size * (0.07 + rand() * 0.07);
        const margin = r + 2;
        const blob = {
            cx: margin + rand() * (size - 2 * margin),
            cy: margin + rand() * (size - 2 * margin),
            r,
        };
        const clear = blobs.every((b) => Math.hypot(b.cx - blob.cx, b.cy - blob.cy) >= (b.r + blob.r) * 1.15 + 2);
        if (clear) blobs.push(blob);
    }
    return blobs;
}

/** Two big islands facing each other across a channel, at a random angle. */
function twinBlobs(size: number, rand: () => number): Blob[] {
    const angle = rand() * Math.PI;
    const centre = size / 2;
    const d = size * 0.25;
    const r = size * 0.16;
    const dx = Math.cos(angle) * d;
    const dy = Math.sin(angle) * d;
    return [
        { cx: centre + dx, cy: centre + dy, r },
        { cx: centre - dx, cy: centre - dy, r },
    ];
}

/** A ring of overlapping lumps around open water in the middle: an atoll. */
function lagoonBlobs(size: number, rand: () => number): Blob[] {
    const count = 10;
    const ring = size * 0.3;
    const start = rand() * Math.PI * 2;
    const blobs: Blob[] = [];
    for (let i = 0; i < count; i++) {
        const angle = start + (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.2;
        blobs.push({
            cx: size / 2 + Math.cos(angle) * ring,
            cy: size / 2 + Math.sin(angle) * ring,
            r: size * (0.09 + rand() * 0.03),
        });
    }
    return blobs;
}

/** Lower the middle of a lagoon map back to sea level, so the ring stays a ring. */
function digLagoon(map: Heightmap): void {
    const centre = map.size / 2;
    const radius = map.size * 0.14;
    for (let y = 0; y < map.corners; y++) {
        for (let x = 0; x < map.corners; x++) {
            if (Math.hypot(x - centre, y - centre) > radius) continue;
            while (map.get(x, y) > 0) map.lower(x, y);
        }
    }
}

/**
 * Every piece of land a walker can cross without getting wet, biggest first.
 * Each is a list of tile indices (ty * size + tx).
 */
export function landComponents(map: Heightmap): number[][] {
    const size = map.size;
    const seen = new Uint8Array(size * size);
    const components: number[][] = [];
    for (let start = 0; start < size * size; start++) {
        if (seen[start] || !isLandTile(map, start % size, Math.floor(start / size))) continue;
        const tiles = [start];
        seen[start] = 1;
        for (let i = 0; i < tiles.length; i++) {
            const x = tiles[i] % size;
            const y = (tiles[i] - x) / size;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if ((dx === 0 && dy === 0) || !canStep(map, x, y, dx, dy)) continue;
                    const j = (y + dy) * size + (x + dx);
                    if (seen[j]) continue;
                    seen[j] = 1;
                    tiles.push(j);
                }
            }
        }
        components.push(tiles);
    }
    return components.sort((a, b) => b.length - a.length);
}

/**
 * Join the two biggest islands with a one-tile-wide strip of land between
 * their closest tiles, so a walker can cross from one to the other.
 */
function linkBiggestIslands(map: Heightmap): void {
    const [a, b] = landComponents(map);
    if (!a || !b) return;
    const size = map.size;
    let from = a[0];
    let to = b[0];
    let best = Infinity;
    for (const i of a) {
        const ix = i % size;
        const iy = (i - ix) / size;
        for (const j of b) {
            const jx = j % size;
            const d = (ix - jx) ** 2 + (iy - (j - jx) / size) ** 2;
            if (d < best) {
                best = d;
                from = i;
                to = j;
            }
        }
    }

    // A path of straight (not diagonal) steps, so each step is walkable.
    const fx = from % size;
    const fy = (from - fx) / size;
    const tx = to % size;
    const ty = (to - tx) / size;
    let x = fx;
    let y = fy;
    while (x !== tx || y !== ty) {
        // Step along whichever axis is further behind the straight line.
        const doneX = tx !== fx ? (x - fx) / (tx - fx) : 1;
        const doneY = ty !== fy ? (y - fy) / (ty - fy) : 1;
        if (doneX <= doneY && x !== tx) x += Math.sign(tx - fx);
        else y += Math.sign(ty - fy);
        makeLand(map, x, y);
    }
}

/** Raise any sea-level corner of a tile, so the tile becomes land. */
function makeLand(map: Heightmap, tx: number, ty: number): void {
    for (const [cx, cy] of [[tx, ty], [tx + 1, ty], [tx, ty + 1], [tx + 1, ty + 1]]) {
        if (map.get(cx, cy) === 0) map.raise(cx, cy);
    }
}
