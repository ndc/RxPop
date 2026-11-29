import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { World } from '../sim/world';
import { surfaceHeight } from '../sim/surface';
import { HEIGHT_SCALE } from './terrainMesh';

const TRIBE_COLOUR = 0x2f5fd0;
const SKIN_COLOUR = 0xf0c8a0;
/** Figures are drawn larger than life (relative to a 1-unit tile) so they read at a distance. */
const FIGURE_SCALE = 1.7;

/** Body (a cone in the tribe colour) plus head, as one geometry with vertex colours. */
function createFigureGeometry(): THREE.BufferGeometry {
    const paint = (geometry: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
        const colour = new THREE.Color(hex);
        const count = geometry.getAttribute('position').count;
        const colours = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
        geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
        return geometry;
    };

    const body = new THREE.ConeGeometry(0.11, 0.3, 8).translate(0, 0.15, 0);
    const head = new THREE.SphereGeometry(0.075, 8, 6).translate(0, 0.35, 0);
    // A small nose-like bump so you can see which way the walker faces (+z).
    const nose = new THREE.BoxGeometry(0.04, 0.04, 0.05).translate(0, 0.35, 0.08);

    const merged = mergeGeometries([
        paint(body.toNonIndexed(), TRIBE_COLOUR),
        paint(head.toNonIndexed(), SKIN_COLOUR),
        paint(nose.toNonIndexed(), SKIN_COLOUR),
    ]);
    if (!merged) throw new Error('failed to build walker geometry');
    return merged;
}

/**
 * Draws every walker with a single instanced mesh. Positions are blended
 * between the last two ticks using `alpha`, so motion is smooth at any frame rate.
 */
export class WalkerView {
    readonly object = new THREE.Group();
    private mesh: THREE.InstancedMesh;
    private readonly geometry = createFigureGeometry();
    private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
    /** Last facing per walker, kept while it stands still. */
    private readonly yaw = new Map<number, number>();
    private readonly matrix = new THREE.Matrix4();
    private readonly position = new THREE.Vector3();
    private readonly rotation = new THREE.Quaternion();
    private readonly scale = new THREE.Vector3().setScalar(FIGURE_SCALE);
    private static readonly UP = new THREE.Vector3(0, 1, 0);

    constructor(capacity = 64) {
        this.mesh = this.createMesh(capacity);
    }

    update(world: World, alpha: number): void {
        const walkers = world.walkers;
        if (walkers.length > this.capacity) {
            this.object.remove(this.mesh);
            this.mesh.dispose();
            this.mesh = this.createMesh(Math.max(walkers.length, this.capacity * 2));
        }

        const half = world.heightmap.size / 2;
        for (let i = 0; i < walkers.length; i++) {
            const w = walkers[i];
            const x = w.prevX + (w.x - w.prevX) * alpha;
            const y = w.prevY + (w.y - w.prevY) * alpha;

            const dx = w.x - w.prevX;
            const dy = w.y - w.prevY;
            let yaw = this.yaw.get(w.id) ?? 0;
            if (dx !== 0 || dy !== 0) {
                yaw = Math.atan2(dx, dy);
                this.yaw.set(w.id, yaw);
            }

            this.position.set(x - half, surfaceHeight(world.heightmap, x, y) * HEIGHT_SCALE, y - half);
            this.rotation.setFromAxisAngle(WalkerView.UP, yaw);
            this.matrix.compose(this.position, this.rotation, this.scale);
            this.mesh.setMatrixAt(i, this.matrix);
        }
        this.mesh.count = walkers.length;
        this.mesh.instanceMatrix.needsUpdate = true;

        // Forget the facing of walkers that are gone (drowned).
        if (this.yaw.size > walkers.length) {
            const alive = new Set(walkers.map((w) => w.id));
            for (const id of this.yaw.keys()) if (!alive.has(id)) this.yaw.delete(id);
        }
    }

    dispose(): void {
        this.mesh.dispose();
        this.geometry.dispose();
        this.material.dispose();
    }

    private get capacity(): number {
        return this.mesh.instanceMatrix.count;
    }

    private createMesh(capacity: number): THREE.InstancedMesh {
        const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        // Instances spread over the whole map; the geometry's own bounds would
        // wrongly cull them when the origin is off-screen.
        mesh.frustumCulled = false;
        this.object.add(mesh);
        return mesh;
    }
}
