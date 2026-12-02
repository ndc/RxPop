import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TribeId } from '../sim/tribe';

/** Tribe colours, by tribe id: blue for the player, then red, green, gold. */
const TRIBE_COLOURS = [0x2f5fd0, 0xc8352b, 0x2f9e4f, 0xd09a2a];

/** Colour of a tribe's clothes and roofs. */
export function tribeColour(tribe: TribeId): number {
    return TRIBE_COLOURS[tribe % TRIBE_COLOURS.length];
}

/** The same colour as a CSS string, for HTML overlays. */
export function tribeCss(tribe: TribeId): string {
    return `#${tribeColour(tribe).toString(16).padStart(6, '0')}`;
}

/** One part of a model: a geometry and the solid colour to paint it. */
export type Part = [geometry: THREE.BufferGeometry, colour: THREE.ColorRepresentation];

/**
 * Merge coloured parts into one geometry with per-vertex colours, so a whole
 * model can be drawn by one (instanced) mesh with `vertexColors: true`.
 */
export function buildModel(parts: Part[]): THREE.BufferGeometry {
    const painted = parts.map(([geometry, colour]) => {
        const flat = geometry.index ? geometry.toNonIndexed() : geometry;
        const c = new THREE.Color(colour);
        const count = flat.getAttribute('position').count;
        const colours = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) c.toArray(colours, i * 3);
        flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
        // Merging needs every part to have the same attributes.
        flat.deleteAttribute('uv');
        return flat;
    });
    const merged = mergeGeometries(painted);
    if (!merged) throw new Error('failed to merge model parts');
    return merged;
}

/**
 * Many copies of one model, drawn by a single instanced mesh that grows as
 * needed. Each frame: `begin()`, `add(matrix)` per copy, then `end()`.
 */
export class InstancePool {
    private mesh: THREE.InstancedMesh;
    private count = 0;

    constructor(
        private readonly parent: THREE.Object3D,
        private readonly geometry: THREE.BufferGeometry,
        private readonly material: THREE.Material,
        capacity = 16,
    ) {
        this.mesh = this.create(capacity);
    }

    begin(): void {
        this.count = 0;
    }

    /**
     * Add one copy. `tint` multiplies the model's colours for this copy only;
     * a pool that uses tints must pass one with every `add`.
     */
    add(matrix: THREE.Matrix4, tint?: THREE.Color): void {
        if (this.count === this.mesh.instanceMatrix.count) this.grow();
        if (tint) this.mesh.setColorAt(this.count, tint);
        this.mesh.setMatrixAt(this.count++, matrix);
    }

    end(): void {
        this.mesh.count = this.count;
        this.mesh.instanceMatrix.needsUpdate = true;
        if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }

    /** Frees the mesh and the geometry (the material may be shared, so it is left alone). */
    dispose(): void {
        this.parent.remove(this.mesh);
        this.mesh.dispose();
        this.geometry.dispose();
    }

    private grow(): void {
        const old = this.mesh;
        this.mesh = this.create(old.instanceMatrix.count * 2);
        (this.mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
        if (old.instanceColor) {
            const capacity = this.mesh.instanceMatrix.count;
            this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
            this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
            (this.mesh.instanceColor.array as Float32Array).set(old.instanceColor.array as Float32Array);
        }
        this.parent.remove(old);
        old.dispose();
    }

    private create(capacity: number): THREE.InstancedMesh {
        const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        // Instances spread over the whole map; the geometry's own bounds would
        // wrongly cull them when the origin is off-screen.
        mesh.frustumCulled = false;
        this.parent.add(mesh);
        return mesh;
    }
}
