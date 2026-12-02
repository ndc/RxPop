import * as THREE from 'three';
import type { World } from '../sim/world';
import type { TribeId } from '../sim/tribe';
import { surfaceHeight } from '../sim/surface';
import { HEIGHT_SCALE } from './terrainMesh';
import { InstancePool, buildModel, tribeColour } from './paint';
import { SEA_SURFACE_Y } from './water';

const SKIN_COLOUR = 0xf0c8a0;
/** Figures are drawn larger than life (relative to a 1-unit tile) so they read at a distance. */
const FIGURE_SCALE = 1.7;
/** Extra size per doubling of strength, so a strong walker stands out from a lone one. */
const SCALE_PER_DOUBLING = 0.25;
/** Strongest walker drawn bigger than the rest; beyond this every walker is the same size. */
const MAX_SCALED_STRENGTH = 32;

/** A walker this close (in ticks) to losing one of its people pulses dark as a warning. */
const WARN_TICKS = 30;
/** Ticks per pulse (10 ticks = 1 s). */
const PULSE_PERIOD = 5;
/** How dark a pulse gets: 0 = no change, 1 = black. */
const PULSE_DEPTH = 0.6;

/**
 * Brightness of a walker that loses someone in `ticksLeft` ticks (fractional,
 * blended between ticks): 1 normally, pulsing down near the moment of loss.
 */
export function warningBrightness(ticksLeft: number): number {
    if (ticksLeft > WARN_TICKS) return 1;
    const wave = 0.5 - 0.5 * Math.cos((2 * Math.PI * ticksLeft) / PULSE_PERIOD);
    return 1 - PULSE_DEPTH * wave;
}

/** How deep (in model units, before scaling) a drowning walker sits: head and shoulders above water. */
const DROWN_DEPTH = 0.2;
/** How far (model units) a drowning walker bobs up and down. */
const BOB_HEIGHT = 0.03;
/** Bobbing speed, in radians per tick. */
const BOB_SPEED = 1.1;

/**
 * Height (world units) of a drowning walker's feet: sunk below the sea
 * surface, bobbing. `time` is in ticks; `id` keeps neighbours out of step.
 */
export function drowningHeight(scale: number, time: number, id: number): number {
    return SEA_SURFACE_Y + scale * (BOB_HEIGHT * Math.sin(time * BOB_SPEED + id) - DROWN_DEPTH);
}

/** Drawn size of a walker with this strength: grows with log2(strength), up to a cap. */
export function figureScale(strength: number): number {
    const s = Math.min(Math.max(strength, 1), MAX_SCALED_STRENGTH);
    return FIGURE_SCALE * (1 + SCALE_PER_DOUBLING * Math.log2(s));
}

/** Body (a cone in the tribe's colour) plus head, as one geometry with vertex colours. */
function createFigureGeometry(tribe: TribeId): THREE.BufferGeometry {
    return buildModel([
        [new THREE.ConeGeometry(0.11, 0.3, 8).translate(0, 0.15, 0), tribeColour(tribe)],
        [new THREE.SphereGeometry(0.075, 8, 6).translate(0, 0.35, 0), SKIN_COLOUR],
        // A small nose-like bump so you can see which way the walker faces (+z).
        [new THREE.BoxGeometry(0.04, 0.04, 0.05).translate(0, 0.35, 0.08), SKIN_COLOUR],
    ]);
}

/**
 * Draws every walker, one instanced mesh per tribe. Positions are blended
 * between the last two ticks using `alpha`, so motion is smooth at any frame rate.
 */
export class WalkerView {
    readonly object = new THREE.Group();
    private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
    private readonly pools = new Map<TribeId, InstancePool>();
    /** Last facing per walker, kept while it stands still. */
    private readonly yaw = new Map<number, number>();
    private readonly matrix = new THREE.Matrix4();
    private readonly position = new THREE.Vector3();
    private readonly rotation = new THREE.Quaternion();
    private readonly scale = new THREE.Vector3();
    private readonly tint = new THREE.Color();
    private static readonly UP = new THREE.Vector3(0, 1, 0);

    update(world: World, alpha: number): void {
        for (const pool of this.pools.values()) pool.begin();

        const half = world.heightmap.size / 2;
        for (const w of world.walkers) {
            const x = w.prevX + (w.x - w.prevX) * alpha;
            const y = w.prevY + (w.y - w.prevY) * alpha;

            const dx = w.x - w.prevX;
            const dy = w.y - w.prevY;
            let yaw = this.yaw.get(w.id) ?? 0;
            if (dx !== 0 || dy !== 0) {
                yaw = Math.atan2(dx, dy);
                this.yaw.set(w.id, yaw);
            }

            const scale = figureScale(w.strength);
            let height = surfaceHeight(world.heightmap, x, y) * HEIGHT_SCALE;
            if (w.isDrowning) height = Math.max(height, drowningHeight(scale, world.tick + alpha, w.id));
            this.position.set(x - half, height, y - half);
            this.rotation.setFromAxisAngle(WalkerView.UP, yaw);
            this.scale.setScalar(scale);
            this.matrix.compose(this.position, this.rotation, this.scale);
            const ticksLeft = w.isDrowning ? w.ticksToNextDrownLoss : w.ticksToNextLoss;
            this.tint.setScalar(warningBrightness(ticksLeft - alpha));
            this.pool(w.tribe).add(this.matrix, this.tint);
        }

        for (const pool of this.pools.values()) pool.end();

        // Forget the facing of walkers that are gone (settled or drowned).
        if (this.yaw.size > world.walkers.length) {
            const alive = new Set(world.walkers.map((w) => w.id));
            for (const id of this.yaw.keys()) if (!alive.has(id)) this.yaw.delete(id);
        }
    }

    dispose(): void {
        for (const pool of this.pools.values()) pool.dispose();
        this.material.dispose();
    }

    private pool(tribe: TribeId): InstancePool {
        let pool = this.pools.get(tribe);
        if (!pool) {
            pool = new InstancePool(this.object, createFigureGeometry(tribe), this.material, 64);
            this.pools.set(tribe, pool);
        }
        return pool;
    }
}
