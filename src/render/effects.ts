import * as THREE from 'three';
import type { GameEvent, World } from '../sim/world';
import { surfaceHeight } from '../sim/surface';
import { HEIGHT_SCALE } from './terrainMesh';
import { tribeColour } from './paint';
import { SEA_SURFACE_Y } from './water';
import { PLAYER, type TribeId } from '../sim/tribe';

const DUST = 0x9a8466;
const WATER = 0x6fb7ff;

/** Never keep more than this many effects alive; the oldest go first. */
const MAX_EFFECTS = 80;

interface Effect {
    mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    age: number;
    duration: number;
    fromScale: number;
    toScale: number;
    fromOpacity: number;
}

/**
 * Short-lived visual effects for things that happen in the simulation:
 * a puff where walkers fight, an expanding ring in the winner's colour when a
 * building is captured, and smaller puffs when an attack is beaten off or a
 * building is left empty. Other gods' work is made visible too: a pulse in
 * their colour on every corner they reshape, and a wide ring where they cast
 * a power. (The viewer's own edits get no pulse; they can see them happen.)
 */
export class EffectsView {
    readonly object = new THREE.Group();
    private readonly effects: Effect[] = [];
    private readonly puff = new THREE.IcosahedronGeometry(1, 1);
    private readonly ring = new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2);

    constructor(private readonly viewer: TribeId = PLAYER) {}

    /** Turn the events of the tick that just ran into effects. */
    addEvents(world: World): void {
        for (const e of world.events) this.add(world, e);
    }

    /** Animate and expire effects. `dt` in seconds. */
    update(dt: number): void {
        for (let i = this.effects.length - 1; i >= 0; i--) {
            const fx = this.effects[i];
            fx.age += dt;
            const t = Math.min(fx.age / fx.duration, 1);
            const eased = 1 - (1 - t) * (1 - t); // fast start, gentle finish
            fx.mesh.scale.setScalar(fx.fromScale + (fx.toScale - fx.fromScale) * eased);
            fx.mesh.material.opacity = fx.fromOpacity * (1 - t);
            if (t >= 1) this.remove(i);
        }
    }

    dispose(): void {
        while (this.effects.length) this.remove(0);
        this.puff.dispose();
        this.ring.dispose();
    }

    /** Show one event right away, e.g. a power the player just cast between ticks. */
    add(world: World, e: GameEvent): void {
        switch (e.kind) {
            case 'fight':
                this.spawn(world, e.x, e.y, this.puff, 0xfff1b8, 0.12, 0.45, 0.45, 0.9, 0.35);
                break;
            case 'drown': {
                // A splash at the sea surface: a ring of water and a little spray.
                const lift = Math.max(0, SEA_SURFACE_Y - surfaceHeight(world.heightmap, e.x, e.y) * HEIGHT_SCALE) + 0.02;
                this.spawn(world, e.x, e.y, this.ring, 0xd8eeff, 0.15, 0.7, 0.6, 0.9, lift);
                this.spawn(world, e.x, e.y, this.puff, 0xffffff, 0.08, 0.25, 0.4, 0.8, lift + 0.1);
                break;
            }
            case 'terraform':
                if (e.tribe === this.viewer) break;
                // Corner coordinates: the corner sits exactly at (x, y).
                this.spawn(world, e.x, e.y, this.ring, tribeColour(e.tribe), 0.3, 1.6, 0.8, 0.9, 0.05);
                this.spawn(world, e.x, e.y, this.puff, tribeColour(e.tribe), 0.12, 0.35, 0.6, 0.9, 0.25);
                break;
            case 'power': {
                const x = e.tx + 0.5;
                const y = e.ty + 0.5;
                if (e.power === 'flood') {
                    // Shown for everyone: great rings of water rolling out across the island.
                    const reach = world.heightmap.size * 0.7;
                    this.spawn(world, x, y, this.ring, WATER, 1, reach, 2.4, 0.9, 0.3);
                    this.spawn(world, x, y, this.ring, WATER, 0.5, reach * 0.6, 2.0, 0.8, 0.3);
                    this.spawn(world, x, y, this.puff, 0xd8eeff, 0.6, 2.5, 1.2, 0.8, 0.4);
                    break;
                }
                if (e.power === 'earthquake') {
                    // Shown for everyone, even the caster: rolling dust rings and a cloud.
                    this.spawn(world, x, y, this.ring, DUST, 0.5, 4.5, 1.2, 0.9, 0.15);
                    this.spawn(world, x, y, this.ring, DUST, 0.3, 3, 1.6, 0.7, 0.4);
                    this.spawn(world, x, y, this.puff, DUST, 0.6, 2.2, 1.4, 0.6, 0.6);
                    break;
                }
                if (e.tribe === this.viewer) break;
                this.spawn(world, x, y, this.ring, tribeColour(e.tribe), 0.5, 4, 1.4, 0.9, 0.1);
                break;
            }
            case 'raid': {
                const x = e.tx + 0.5;
                const y = e.ty + 0.5;
                if (e.result === 'captured') {
                    this.spawn(world, x, y, this.ring, tribeColour(e.attacker), 0.3, 2.4, 1.0, 0.95, 0.15);
                    this.spawn(world, x, y, this.puff, 0xffffff, 0.2, 0.7, 0.5, 0.8, 0.5);
                } else if (e.result === 'repelled') {
                    this.spawn(world, x, y, this.puff, 0xff6a5a, 0.15, 0.5, 0.4, 0.8, 0.5);
                } else {
                    this.spawn(world, x, y, this.puff, 0x55504a, 0.3, 1.1, 0.9, 0.85, 0.4);
                }
                break;
            }
        }
    }

    private spawn(
        world: World, x: number, y: number, geometry: THREE.BufferGeometry, colour: number,
        fromScale: number, toScale: number, duration: number, fromOpacity: number, lift: number,
    ): void {
        if (this.effects.length >= MAX_EFFECTS) this.remove(0);
        const half = world.heightmap.size / 2;
        const material = new THREE.MeshBasicMaterial({
            color: colour, transparent: true, opacity: fromOpacity, depthWrite: false,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x - half, surfaceHeight(world.heightmap, x, y) * HEIGHT_SCALE + lift, y - half);
        mesh.scale.setScalar(fromScale);
        mesh.renderOrder = 3; // over the water and the land
        this.object.add(mesh);
        this.effects.push({ mesh, age: 0, duration, fromScale, toScale, fromOpacity });
    }

    private remove(index: number): void {
        const [fx] = this.effects.splice(index, 1);
        this.object.remove(fx.mesh);
        fx.mesh.material.dispose(); // geometries are shared
    }
}
