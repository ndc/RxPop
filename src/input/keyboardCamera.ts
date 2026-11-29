import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Keyboard camera controls on top of OrbitControls. Keys are held, not tapped:
 *   W A S D / arrows  pan across the map (relative to where the camera faces)
 *   Q / E             rotate around the view centre
 *   R / F  (+ / -)    zoom in / out
 *   Home              reset to the starting view
 */

const PAN_SPEED = 0.9; // fraction of the camera distance per second
const ROTATE_SPEED = 1.6; // radians per second
const ZOOM_SPEED = 1.5; // exponential factor per second

const ACTIONS: Record<string, string> = {
    KeyW: 'forward', ArrowUp: 'forward',
    KeyS: 'back', ArrowDown: 'back',
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    KeyQ: 'rotateLeft', KeyE: 'rotateRight',
    KeyR: 'zoomIn', Equal: 'zoomIn', NumpadAdd: 'zoomIn',
    KeyF: 'zoomOut', Minus: 'zoomOut', NumpadSubtract: 'zoomOut',
};

export class KeyboardCamera {
    private readonly held = new Set<string>();
    private readonly homePosition: THREE.Vector3;
    private readonly homeTarget: THREE.Vector3;

    // Scratch vectors, reused every frame.
    private readonly offset = new THREE.Vector3();
    private readonly forward = new THREE.Vector3();
    private readonly right = new THREE.Vector3();
    private readonly move = new THREE.Vector3();

    constructor(
        private readonly camera: THREE.Camera,
        private readonly controls: OrbitControls,
        target: Window = window,
    ) {
        this.homePosition = camera.position.clone();
        this.homeTarget = controls.target.clone();

        target.addEventListener('keydown', (e) => this.onKeyDown(e));
        target.addEventListener('keyup', (e) => this.held.delete(ACTIONS[e.code]));
        // Releasing a key while the window is unfocused never fires keyup.
        target.addEventListener('blur', () => this.held.clear());
    }

    /** Apply held keys. Call once per frame, before `controls.update()`. */
    update(dt: number): void {
        if (this.held.size === 0) return;
        const { camera, controls } = this;

        this.offset.subVectors(camera.position, controls.target);
        const distance = this.offset.length();

        // Pan: move the target and camera together across the ground plane.
        this.forward.set(-this.offset.x, 0, -this.offset.z).normalize();
        this.right.set(-this.forward.z, 0, this.forward.x);
        this.move.set(0, 0, 0);
        if (this.held.has('forward')) this.move.add(this.forward);
        if (this.held.has('back')) this.move.sub(this.forward);
        if (this.held.has('right')) this.move.add(this.right);
        if (this.held.has('left')) this.move.sub(this.right);
        if (this.move.lengthSq() > 0) {
            this.move.normalize().multiplyScalar(PAN_SPEED * distance * dt);
            controls.target.add(this.move);
        }

        // Rotate around the vertical axis through the target.
        let turn = 0;
        if (this.held.has('rotateLeft')) turn -= 1;
        if (this.held.has('rotateRight')) turn += 1;
        if (turn !== 0) this.offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn * ROTATE_SPEED * dt);

        // Zoom: scale the distance, clamped to the orbit limits.
        let zoom = 0;
        if (this.held.has('zoomIn')) zoom -= 1;
        if (this.held.has('zoomOut')) zoom += 1;
        if (zoom !== 0) {
            const wanted = THREE.MathUtils.clamp(
                distance * Math.exp(zoom * ZOOM_SPEED * dt),
                controls.minDistance,
                controls.maxDistance,
            );
            this.offset.setLength(wanted);
        }

        camera.position.copy(controls.target).add(this.offset);
    }

    reset(): void {
        this.controls.target.copy(this.homeTarget);
        this.camera.position.copy(this.homePosition);
    }

    private onKeyDown(e: KeyboardEvent): void {
        if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser shortcuts alone
        if (e.code === 'Home') {
            this.reset();
            e.preventDefault();
            return;
        }
        const action = ACTIONS[e.code];
        if (!action) return;
        this.held.add(action);
        e.preventDefault(); // stop arrow keys scrolling the page
    }
}
