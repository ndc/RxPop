import * as THREE from 'three';
import type { Heightmap } from '../sim/heightmap';
import { cornerToWorld } from '../render/terrainMesh';

export interface Corner {
    x: number;
    y: number;
}

/** Turns a mouse position into the heightmap corner under it. */
export class TerrainPicker {
    private readonly raycaster = new THREE.Raycaster();
    private readonly ndc = new THREE.Vector2();

    constructor(
        private readonly camera: THREE.Camera,
        private readonly canvas: HTMLCanvasElement,
        private readonly terrain: THREE.Object3D,
        private readonly map: Heightmap,
    ) {}

    /** The corner nearest to where the ray from (clientX, clientY) hits the land, or null for a miss. */
    pick(clientX: number, clientY: number): Corner | null {
        const rect = this.canvas.getBoundingClientRect();
        this.ndc.set(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.ndc, this.camera);

        const hit = this.raycaster.intersectObject(this.terrain, false)[0];
        if (!hit) return null;

        const half = this.map.size / 2;
        const x = THREE.MathUtils.clamp(Math.round(hit.point.x + half), 0, this.map.size);
        const y = THREE.MathUtils.clamp(Math.round(hit.point.z + half), 0, this.map.size);
        return { x, y };
    }
}

/** A small marker that sits on the hovered corner. */
export class CornerMarker {
    readonly object: THREE.Mesh;

    constructor() {
        this.object = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.18),
            new THREE.MeshBasicMaterial({ color: 0xffe14d, depthTest: false }),
        );
        this.object.renderOrder = 2; // always visible, even behind a hill
        this.object.visible = false;
    }

    show(map: Heightmap, corner: Corner | null): void {
        if (!corner) {
            this.object.visible = false;
            return;
        }
        cornerToWorld(map, corner.x, corner.y, this.object.position);
        this.object.position.y += 0.15;
        this.object.visible = true;
    }
}
