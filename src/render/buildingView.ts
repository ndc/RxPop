import * as THREE from 'three';
import type { World } from '../sim/world';
import type { TribeId } from '../sim/tribe';
import { BuildingLevel } from '../sim/flatness';
import { surfaceHeight } from '../sim/surface';
import { HEIGHT_SCALE } from './terrainMesh';
import { InstancePool, type Part, buildModel, tribeColour } from './paint';

const WALL = 0xeadfc4; // plaster
const STONE = 0xa9a39a;
const DARK = 0x4a3a2a; // doors, gates

/** A box of size w×h×d sitting on y, centred on (x, z). */
function box(w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
    return new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
}

/** A four-sided pyramid roof covering w×d (with a little overhang), of height h, sitting on y. */
function roof(w: number, d: number, h: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
    return new THREE.ConeGeometry(Math.SQRT1_2, 1, 4)
        .rotateY(Math.PI / 4) // square base aligned with the axes, 1×1
        .scale(w * 1.15, h, d * 1.15)
        .translate(x, y + h / 2, z);
}

/** A round tower of radius r and height h with a pointed cap. */
function tower(r: number, h: number, x: number, z: number, cap: number): Part[] {
    return [
        [new THREE.CylinderGeometry(r, r * 1.1, h, 8).translate(x, h / 2, z), STONE],
        [new THREE.ConeGeometry(r * 1.3, r * 2.2, 8).translate(x, h + r * 1.1, z), cap],
    ];
}

type ModelBuilder = (roofColour: number) => THREE.BufferGeometry;

/**
 * Models are centred on the building's tile and sized to fit inside its claim:
 * a hut fits one tile, house and manor fit 3×3, a castle fits 5×5. Roofs are
 * painted in the owning tribe's colour.
 */
const MODELS: Record<Exclude<BuildingLevel, BuildingLevel.None>, ModelBuilder> = {
    [BuildingLevel.Hut]: (r) => buildModel([
        [box(0.45, 0.25, 0.45), WALL],
        [roof(0.45, 0.45, 0.3, 0, 0.25), r],
        [box(0.1, 0.15, 0.02, 0, 0, 0.23), DARK],
    ]),
    [BuildingLevel.House]: (r) => buildModel([
        [box(0.9, 0.35, 0.7), WALL],
        [roof(0.9, 0.7, 0.4, 0, 0.35), r],
        [box(0.12, 0.3, 0.12, 0.25, 0.45, -0.1), STONE], // chimney
        [box(0.14, 0.2, 0.02, 0, 0, 0.355), DARK],
    ]),
    [BuildingLevel.Manor]: (r) => buildModel([
        [box(1.5, 0.5, 1.0), WALL],
        [roof(1.5, 1.0, 0.45, 0, 0.5), r],
        [box(0.45, 0.95, 0.45, 0.6, 0, 0.45), WALL], // corner tower
        [roof(0.45, 0.45, 0.4, 0.6, 0.95, 0.45), r],
        [box(0.18, 0.28, 0.02, -0.2, 0, 0.505), DARK],
    ]),
    [BuildingLevel.Castle]: (r) => {
        const half = 1.3;
        const wallH = 0.5;
        return buildModel([
            // Keep
            [box(1.1, 1.0, 1.1), STONE],
            [roof(1.1, 1.1, 0.6, 0, 1.0), r],
            // Curtain walls
            [box(half * 2, wallH, 0.16, 0, 0, -half), STONE],
            [box(half * 2, wallH, 0.16, 0, 0, half), STONE],
            [box(0.16, wallH, half * 2, -half, 0, 0), STONE],
            [box(0.16, wallH, half * 2, half, 0, 0), STONE],
            [box(0.4, 0.35, 0.04, 0, 0, half + 0.08), DARK], // gate
            // Corner towers
            ...tower(0.25, 0.9, -half, -half, r),
            ...tower(0.25, 0.9, half, -half, r),
            ...tower(0.25, 0.9, -half, half, r),
            ...tower(0.25, 0.9, half, half, r),
        ]);
    },
};

/** Draws every building on its (flat) tile: one instanced mesh per tribe and level. */
export class BuildingView {
    readonly object = new THREE.Group();
    private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    private readonly pools = new Map<string, InstancePool>();
    private readonly matrix = new THREE.Matrix4();

    update(world: World): void {
        for (const pool of this.pools.values()) pool.begin();

        const half = world.heightmap.size / 2;
        for (const b of world.buildings) {
            if (b.level === BuildingLevel.None) continue;
            const cx = b.tx + 0.5;
            const cy = b.ty + 0.5;
            const y = surfaceHeight(world.heightmap, cx, cy) * HEIGHT_SCALE;
            this.matrix.makeTranslation(cx - half, y, cy - half);
            this.pool(b.tribe, b.level).add(this.matrix);
        }

        for (const pool of this.pools.values()) pool.end();
    }

    dispose(): void {
        for (const pool of this.pools.values()) pool.dispose();
        this.material.dispose();
    }

    private pool(tribe: TribeId, level: Exclude<BuildingLevel, BuildingLevel.None>): InstancePool {
        const key = `${tribe}:${level}`;
        let pool = this.pools.get(key);
        if (!pool) {
            pool = new InstancePool(this.object, MODELS[level](tribeColour(tribe)), this.material);
            this.pools.set(key, pool);
        }
        return pool;
    }
}
