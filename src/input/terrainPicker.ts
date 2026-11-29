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

    /** The tile under (clientX, clientY), as { x, y } tile coordinates, or null for a miss. */
    pickTile(clientX: number, clientY: number): Corner | null {
        const point = this.hitPoint(clientX, clientY);
        if (!point) return null;
        const half = this.map.size / 2;
        return {
            x: THREE.MathUtils.clamp(Math.floor(point.x + half), 0, this.map.size - 1),
            y: THREE.MathUtils.clamp(Math.floor(point.z + half), 0, this.map.size - 1),
        };
    }

    /** The corner nearest to where the ray from (clientX, clientY) hits the land, or null for a miss. */
    pick(clientX: number, clientY: number): Corner | null {
        const point = this.hitPoint(clientX, clientY);
        if (!point) return null;
        const half = this.map.size / 2;
        const x = THREE.MathUtils.clamp(Math.round(point.x + half), 0, this.map.size);
        const y = THREE.MathUtils.clamp(Math.round(point.z + half), 0, this.map.size);
        return { x, y };
    }

    private hitPoint(clientX: number, clientY: number): THREE.Vector3 | null {
        const rect = this.canvas.getBoundingClientRect();
        this.ndc.set(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.ndc, this.camera);

        const hit = this.raycaster.intersectObject(this.terrain, false)[0];
        return hit ? hit.point : null;
    }
}

const AFFORDABLE_COLOUR = 0xffe14d;
const UNAFFORDABLE_COLOUR = 0xff5a4f;

/** What raising and lowering the hovered corner would cost, and what can be paid. */
export interface CostPreview {
    raise: number;
    lower: number;
    mana: number;
}

/**
 * A small marker on the hovered corner, plus a label by the cursor with the
 * mana cost of raising (▲) and lowering (▼) it. The marker turns red when a
 * raise can't be afforded; each cost turns red when it can't be paid.
 */
export class CornerMarker {
    readonly object: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>;
    private readonly label: HTMLElement;

    constructor(parent: HTMLElement = document.body) {
        this.object = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.18),
            new THREE.MeshBasicMaterial({ color: AFFORDABLE_COLOUR, depthTest: false }),
        );
        this.object.renderOrder = 2; // always visible, even behind a hill
        this.object.visible = false;

        this.label = document.createElement('div');
        Object.assign(this.label.style, {
            position: 'fixed', display: 'none', padding: '2px 6px', borderRadius: '4px',
            background: 'rgba(12, 22, 34, 0.75)', color: '#eef3f8', pointerEvents: 'none',
            font: '12px/1.4 system-ui, sans-serif', fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
        });
        parent.appendChild(this.label);
    }

    /** Place the marker on `corner` (or hide it). `cursor` positions the cost label. */
    show(map: Heightmap, corner: Corner | null, cost?: CostPreview, cursor?: { x: number; y: number }): void {
        if (!corner) {
            this.object.visible = false;
            this.label.style.display = 'none';
            return;
        }
        cornerToWorld(map, corner.x, corner.y, this.object.position);
        this.object.position.y += 0.15;
        this.object.visible = true;

        if (!cost || !cursor) {
            this.label.style.display = 'none';
            return;
        }
        const canRaise = cost.raise <= cost.mana;
        this.object.material.color.setHex(canRaise ? AFFORDABLE_COLOUR : UNAFFORDABLE_COLOUR);

        const part = (symbol: string, value: number): string =>
            `<span style="color:${value <= cost.mana ? 'inherit' : '#ff8a80'}">${symbol} ${value}</span>`;
        this.label.innerHTML = `${part('▲', cost.raise)} &nbsp; ${part('▼', cost.lower)}`;
        this.label.style.left = `${cursor.x + 14}px`;
        this.label.style.top = `${cursor.y + 14}px`;
        this.label.style.display = 'block';
    }
}
