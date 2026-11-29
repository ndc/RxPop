import * as THREE from 'three';
import type { World } from '../sim/world';
import { BuildingLevel } from '../sim/flatness';
import { surfaceHeight } from '../sim/surface';
import { HEIGHT_SCALE } from './terrainMesh';
import { type Part, TRIBE_COLOUR, buildModel } from './paint';

const WALL = 0xeadfc4; // plaster
const STONE = 0xa9a39a;
const DARK = 0x4a3a2a; // doors, gates
const ROOF = TRIBE_COLOUR;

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
function tower(r: number, h: number, x: number, z: number): Part[] {
    return [
        [new THREE.CylinderGeometry(r, r * 1.1, h, 8).translate(x, h / 2, z), STONE],
        [new THREE.ConeGeometry(r * 1.3, r * 2.2, 8).translate(x, h + r * 1.1, z), ROOF],
    ];
}

/**
 * Models are centred on the building's tile and sized to fit inside its claim:
 * a hut fits one tile, house and manor fit 3×3, a castle fits 5×5.
 */
const MODELS: Record<Exclude<BuildingLevel, BuildingLevel.None>, () => THREE.BufferGeometry> = {
    [BuildingLevel.Hut]: () => buildModel([
        [box(0.45, 0.25, 0.45), WALL],
        [roof(0.45, 0.45, 0.3, 0, 0.25), ROOF],
        [box(0.1, 0.15, 0.02, 0, 0, 0.23), DARK],
    ]),
    [BuildingLevel.House]: () => buildModel([
        [box(0.9, 0.35, 0.7), WALL],
        [roof(0.9, 0.7, 0.4, 0, 0.35), ROOF],
        [box(0.12, 0.3, 0.12, 0.25, 0.45, -0.1), STONE], // chimney
        [box(0.14, 0.2, 0.02, 0, 0, 0.355), DARK],
    ]),
    [BuildingLevel.Manor]: () => buildModel([
        [box(1.5, 0.5, 1.0), WALL],
        [roof(1.5, 1.0, 0.45, 0, 0.5), ROOF],
        [box(0.45, 0.95, 0.45, 0.6, 0, 0.45), WALL], // corner tower
        [roof(0.45, 0.45, 0.4, 0.6, 0.95, 0.45), ROOF],
        [box(0.18, 0.28, 0.02, -0.2, 0, 0.505), DARK],
    ]),
    [BuildingLevel.Castle]: () => {
        const half = 1.3;
        const wallH = 0.5;
        return buildModel([
            // Keep
            [box(1.1, 1.0, 1.1), STONE],
            [roof(1.1, 1.1, 0.6, 0, 1.0), ROOF],
            // Curtain walls
            [box(half * 2, wallH, 0.16, 0, 0, -half), STONE],
            [box(half * 2, wallH, 0.16, 0, 0, half), STONE],
            [box(0.16, wallH, half * 2, -half, 0, 0), STONE],
            [box(0.16, wallH, half * 2, half, 0, 0), STONE],
            [box(0.4, 0.35, 0.04, 0, 0, half + 0.08), DARK], // gate
            // Corner towers
            ...tower(0.25, 0.9, -half, -half),
            ...tower(0.25, 0.9, half, -half),
            ...tower(0.25, 0.9, -half, half),
            ...tower(0.25, 0.9, half, half),
        ]);
    },
};

/** One instanced mesh per building level; resized as the number of buildings grows. */
class LevelMeshes {
    private mesh: THREE.InstancedMesh;

    constructor(
        private readonly parent: THREE.Object3D,
        private readonly geometry: THREE.BufferGeometry,
        private readonly material: THREE.Material,
    ) {
        this.mesh = this.create(16);
    }

    set(matrices: THREE.Matrix4[]): void {
        if (matrices.length > this.mesh.instanceMatrix.count) {
            this.parent.remove(this.mesh);
            this.mesh.dispose();
            this.mesh = this.create(Math.max(matrices.length, this.mesh.instanceMatrix.count * 2));
        }
        matrices.forEach((m, i) => this.mesh.setMatrixAt(i, m));
        this.mesh.count = matrices.length;
        this.mesh.instanceMatrix.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.dispose();
        this.geometry.dispose();
    }

    private create(capacity: number): THREE.InstancedMesh {
        const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
        mesh.count = 0;
        mesh.frustumCulled = false; // instances are spread over the whole map
        this.parent.add(mesh);
        return mesh;
    }
}

/** Draws every building, standing on its (flat) tile. */
export class BuildingView {
    readonly object = new THREE.Group();
    private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    private readonly meshes = new Map<BuildingLevel, LevelMeshes>();
    private readonly matrices = new Map<BuildingLevel, THREE.Matrix4[]>();

    constructor() {
        for (const [level, build] of Object.entries(MODELS)) {
            const l = Number(level) as BuildingLevel;
            this.meshes.set(l, new LevelMeshes(this.object, build(), this.material));
            this.matrices.set(l, []);
        }
    }

    update(world: World): void {
        for (const list of this.matrices.values()) list.length = 0;

        const half = world.heightmap.size / 2;
        for (const b of world.buildings) {
            const list = this.matrices.get(b.level);
            if (!list) continue;
            const cx = b.tx + 0.5;
            const cy = b.ty + 0.5;
            const y = surfaceHeight(world.heightmap, cx, cy) * HEIGHT_SCALE;
            list.push(new THREE.Matrix4().makeTranslation(cx - half, y, cy - half));
        }

        for (const [level, mesh] of this.meshes) mesh.set(this.matrices.get(level)!);
    }

    dispose(): void {
        for (const mesh of this.meshes.values()) mesh.dispose();
        this.material.dispose();
    }
}
