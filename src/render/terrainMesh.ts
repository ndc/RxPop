import * as THREE from 'three';
import type { Heightmap } from '../sim/heightmap';
import { splitsAlongAC } from '../sim/surface';

/** World units per height step. One tile is 1×1 world unit. */
export const HEIGHT_SCALE = 0.5;

/** World position of a heightmap corner. The map is centred on the origin. */
export function cornerToWorld(map: Heightmap, x: number, y: number, out = new THREE.Vector3()): THREE.Vector3 {
    const half = map.size / 2;
    return out.set(x - half, map.get(x, y) * HEIGHT_SCALE, y - half);
}

export const SEABED_COLOUR = 0xb8a878;

const COLOURS = {
    seabed: new THREE.Color(SEABED_COLOUR),
    sand: new THREE.Color(0xe0cf8f),
    grassLow: new THREE.Color(0x6bb04f),
    grassHigh: new THREE.Color(0x4a8f3e),
    rock: new THREE.Color(0x8f877b),
    snow: new THREE.Color(0xf2f4f5),
    swamp: new THREE.Color(0x56603a),
};

const VERTS_PER_TILE = 6; // two triangles, not shared, so each tile is flat-coloured

/**
 * The land surface as one mesh: two triangles per tile, coloured by height.
 * Call `update` after editing the heightmap; it rewrites the buffers in place.
 */
export class TerrainMesh {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
    private readonly positions: Float32Array;
    private readonly colours: Float32Array;

    constructor(map: Heightmap) {
        const count = map.size * map.size * VERTS_PER_TILE;
        this.positions = new Float32Array(count * 3);
        this.colours = new Float32Array(count * 3);

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(this.colours, 3));

        const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
        this.mesh = new THREE.Mesh(geometry, material);
        this.update(map);
    }

    /** Rewrite the mesh from the heightmap. `isSwamp` marks tiles to paint as swamp. */
    update(map: Heightmap, isSwamp: (tx: number, ty: number) => boolean = () => false): void {
        const half = map.size / 2;
        const colour = new THREE.Color();
        let v = 0;

        const put = (cx: number, cy: number, h: number): void => {
            const i = v * 3;
            this.positions[i] = cx - half;
            this.positions[i + 1] = h * HEIGHT_SCALE;
            this.positions[i + 2] = cy - half;
            this.colours[i] = colour.r;
            this.colours[i + 1] = colour.g;
            this.colours[i + 2] = colour.b;
            v++;
        };

        for (let ty = 0; ty < map.size; ty++) {
            for (let tx = 0; tx < map.size; tx++) {
                // Corners: a = top-left, b = top-right, c = bottom-right, d = bottom-left.
                const a = map.get(tx, ty);
                const b = map.get(tx + 1, ty);
                const c = map.get(tx + 1, ty + 1);
                const d = map.get(tx, ty + 1);

                if (isSwamp(tx, ty)) colour.copy(COLOURS.swamp);
                else tileColour(a, b, c, d, map.maxHeight, colour);
                // Faint checkerboard so individual tiles stay readable.
                if ((tx + ty) % 2 === 0) colour.multiplyScalar(0.95);

                // Same split rule as surfaceHeight, so walkers stand exactly on the land.
                if (splitsAlongAC(a, b, c, d)) {
                    put(tx, ty, a); put(tx, ty + 1, d); put(tx + 1, ty + 1, c);
                    put(tx, ty, a); put(tx + 1, ty + 1, c); put(tx + 1, ty, b);
                } else {
                    put(tx, ty, a); put(tx, ty + 1, d); put(tx + 1, ty, b);
                    put(tx + 1, ty, b); put(tx, ty + 1, d); put(tx + 1, ty + 1, c);
                }
            }
        }

        const geometry = this.mesh.geometry;
        geometry.attributes.position.needsUpdate = true;
        geometry.attributes.color.needsUpdate = true;
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}

function tileColour(a: number, b: number, c: number, d: number, maxHeight: number, out: THREE.Color): THREE.Color {
    const lo = Math.min(a, b, c, d);
    const hi = Math.max(a, b, c, d);
    if (hi === 0) return out.copy(COLOURS.seabed);
    if (lo === 0) return out.copy(COLOURS.sand);

    const t = (a + b + c + d) / 4 / maxHeight; // 0..1 relative elevation
    if (t > 0.8) return out.copy(COLOURS.snow);
    if (t > 0.6) return out.copy(COLOURS.rock);
    out.copy(COLOURS.grassLow).lerp(COLOURS.grassHigh, t / 0.6);
    // Flat tiles (where houses will go later) are slightly brighter.
    if (lo === hi) out.offsetHSL(0, 0, 0.04);
    return out;
}
