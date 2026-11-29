import * as THREE from 'three';
import type { World } from '../sim/world';
import type { TribeId } from '../sim/tribe';
import { surfaceHeight } from '../sim/surface';
import { HEIGHT_SCALE } from './terrainMesh';
import { buildModel, tribeColour } from './paint';

const POLE = 0x6b4b2a;

/** A tall pole with a pennant in the tribe's colour, pointing along +x. */
function createFlagGeometry(tribe: TribeId): THREE.BufferGeometry {
    const pennant = new THREE.BufferGeometry();
    pennant.setAttribute('position', new THREE.Float32BufferAttribute([
        0, 1.5, 0, 0, 1.1, 0, 0.6, 1.3, 0, // front
        0, 1.5, 0, 0.6, 1.3, 0, 0, 1.1, 0, // back
    ], 3));
    pennant.computeVertexNormals();
    return buildModel([
        [new THREE.CylinderGeometry(0.03, 0.04, 1.6, 6).translate(0, 0.8, 0), POLE],
        [new THREE.SphereGeometry(0.06, 8, 6).translate(0, 1.62, 0), 0xffe7a0],
        [pennant, tribeColour(tribe)],
    ]);
}

/** Shows each tribe's beacon as a flag, gently swaying. Hidden while a tribe has none. */
export class BeaconView {
    readonly object = new THREE.Group();
    private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    private readonly flags = new Map<TribeId, THREE.Mesh>();

    update(world: World, timeSeconds: number): void {
        const half = world.heightmap.size / 2;
        for (const tribe of world.tribes) {
            const beacon = tribe.beacon;
            const flag = this.flag(tribe.id);
            flag.visible = beacon !== null;
            if (!beacon) continue;
            const cx = beacon.tx + 0.5;
            const cy = beacon.ty + 0.5;
            flag.position.set(cx - half, surfaceHeight(world.heightmap, cx, cy) * HEIGHT_SCALE, cy - half);
            flag.rotation.y = Math.sin(timeSeconds * 1.7 + tribe.id) * 0.35;
        }
    }

    dispose(): void {
        for (const flag of this.flags.values()) flag.geometry.dispose();
        this.material.dispose();
    }

    private flag(tribe: TribeId): THREE.Mesh {
        let flag = this.flags.get(tribe);
        if (!flag) {
            flag = new THREE.Mesh(createFlagGeometry(tribe), this.material);
            this.object.add(flag);
            this.flags.set(tribe, flag);
        }
        return flag;
    }
}
