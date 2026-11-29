import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { generateIsland } from './sim/heightmap';
import * as rx from 'rxjs';
import { World } from './sim/world';
import { startScripts } from './script/host';
import { PERSONA_SCRIPTS } from './scripts';
import { ScriptPanel } from './ui/scriptPanel';
import { type Controller, PLAYER, RIVAL } from './sim/tribe';
import { findStartPositions } from './sim/startPositions';
import { FixedStepLoop } from './sim/gameLoop';
import { terraformCost } from './sim/mana';
import { SEABED_COLOUR, TerrainMesh } from './render/terrainMesh';
import { createWater } from './render/water';
import { WalkerView } from './render/walkerView';
import { BuildingView } from './render/buildingView';
import { EffectsView } from './render/effects';
import { Hud } from './ui/hud';
import { GameOverScreen } from './ui/gameOver';
import { PowerBar, type Tool, toolForAction } from './ui/powerBar';
import { BeaconView } from './render/beaconView';
import { AlertFeed, alertsFor } from './ui/alerts';
import { type Action, isTyping, loadKeyMap } from './input/keybindings';
import { CornerMarker, TerrainPicker } from './input/terrainPicker';
import { KeyboardCamera } from './input/keyboardCamera';

const MAP_SIZE = 48;
const SEED = 7;
const STARTING_WALKERS = 10;
const TRIBES: Controller[] = [{ kind: 'human' }, { kind: 'ai', persona: 'builder' }];

const canvas = document.getElementById('app') as HTMLCanvasElement;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const SKY = 0x9cc8e8;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, MAP_SIZE * 1.5, MAP_SIZE * 3.5);

scene.add(new THREE.HemisphereLight(0xdfefff, 0x3a4a2a, 0.9));
const sun = new THREE.DirectionalLight(0xfff2d8, 1.8);
sun.position.set(MAP_SIZE * 0.4, MAP_SIZE, MAP_SIZE * 0.25);
scene.add(sun);

// --- World ---------------------------------------------------------------
const world = new World(generateIsland(MAP_SIZE, SEED), SEED, TRIBES);
const heightmap = world.heightmap;
// Each tick's events (fights, raids) become short visual effects.
const simLoop = new FixedStepLoop(() => {
    world.step();
    effects.addEvents(world);
    for (const alert of alertsFor(world.events, PLAYER)) alertFeed.push(alert, performance.now());
});
const terrain = new TerrainMesh(heightmap);
scene.add(terrain.mesh);
scene.add(createWater(MAP_SIZE, SEABED_COLOUR));

// Each tribe starts as a cluster of walkers at opposite ends of the island.
const starts = findStartPositions(heightmap);
if (!starts) throw new Error('the island is too small for two tribes');
const [playerStart, rivalStart] = starts;
world.spawnWalkersNear(STARTING_WALKERS, PLAYER, playerStart.tx, playerStart.ty);
world.spawnWalkersNear(STARTING_WALKERS, RIVAL, rivalStart.tx, rivalStart.ty);

// Computer-controlled tribes are played by god scripts (src/scripts), given RxJS as `rx`.
startScripts(world, rx);

// You can script your own god too: the panel runs your code alongside your clicks.
// It starts with the rival's builder script as an example to read and change.
const scriptPanel = new ScriptPanel(world.god(PLAYER), rx, PERSONA_SCRIPTS.builder);

const walkerView = new WalkerView();
scene.add(walkerView.object);
const buildingView = new BuildingView();
scene.add(buildingView.object);
const effects = new EffectsView();
scene.add(effects.object);

const hud = new Hud();
// Restarting simply reloads the page: a fresh world with the same seed.
const gameOver = new GameOverScreen(() => window.location.reload());

// Dev builds only: expose the world for poking at from the browser console.
// Edits to world.heightmap show up on the next frame (the mesh follows its version).
if (import.meta.env.DEV) Object.assign(window, { world, terrain });

// --- Camera --------------------------------------------------------------
// Start looking at the player's own people (Home returns here).
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
const lookAt = new THREE.Vector3(playerStart.tx + 0.5 - MAP_SIZE / 2, 0, playerStart.ty + 0.5 - MAP_SIZE / 2);
camera.position.copy(lookAt).add(new THREE.Vector3(0, 18, 18));

const controls = new OrbitControls(camera, canvas);
controls.target.copy(lookAt);
controls.enableDamping = true;
controls.screenSpacePanning = false; // pan slides across the ground plane
controls.minPolarAngle = 0.25; // not quite straight down
controls.maxPolarAngle = 1.2; // never down at the horizon
controls.minDistance = 8;
controls.maxDistance = MAP_SIZE * 1.6;

// Keep the orbit target over the map so you can't pan off into the ocean.
const half = MAP_SIZE / 2;
controls.addEventListener('change', () => {
    const t = controls.target;
    const clampedX = THREE.MathUtils.clamp(t.x, -half, half);
    const clampedZ = THREE.MathUtils.clamp(t.z, -half, half);
    if (clampedX !== t.x || clampedZ !== t.z || t.y !== 0) {
        const shift = new THREE.Vector3(clampedX - t.x, -t.y, clampedZ - t.z);
        t.add(shift);
        camera.position.add(shift);
    }
});
controls.update();
const keyboardCamera = new KeyboardCamera(camera, controls);

/** Slide the camera so it looks at tile (tx, ty), keeping its angle and distance. */
function focusOn(tx: number, ty: number): void {
    const target = new THREE.Vector3(tx + 0.5 - MAP_SIZE / 2, 0, ty + 0.5 - MAP_SIZE / 2);
    camera.position.add(target.clone().sub(controls.target));
    controls.target.copy(target);
}

// Messages about things that matter to you (raids on your buildings, rival
// powers); click one to look at where it happened.
const alertFeed = new AlertFeed(focusOn);

// --- Terraforming input --------------------------------------------------
// A click (press and release without moving) shapes the land: left raises,
// right lowers. A drag still goes to the camera: left orbits, right pans.
const picker = new TerrainPicker(camera, canvas, terrain.mesh, heightmap);
const marker = new CornerMarker();
scene.add(marker.object);

const CLICK_MAX_MOVE_PX = 5;
let press: { x: number; y: number; button: number } | null = null;

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
    press = { x: e.clientX, y: e.clientY, button: e.button };
});

// Where the mouse is over the map, or null. The hovered corner and its costs
// are refreshed every frame, since the camera, land and mana all change.
let cursor: { x: number; y: number } | null = null;

canvas.addEventListener('pointermove', (e) => {
    cursor = { x: e.clientX, y: e.clientY };
});

canvas.addEventListener('pointerleave', () => {
    cursor = null;
});

function updateHover(): void {
    const corner = cursor ? picker.pick(cursor.x, cursor.y) : null;
    if (!corner || !cursor) {
        marker.show(heightmap, null);
        return;
    }
    marker.show(heightmap, corner, {
        raise: terraformCost(heightmap, corner.x, corner.y, 'raise'),
        lower: terraformCost(heightmap, corner.x, corner.y, 'lower'),
        mana: world.mana,
    }, cursor);
}

canvas.addEventListener('pointerup', (e) => {
    const start = press;
    press = null;
    if (!start || start.button !== e.button) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_MAX_MOVE_PX) return; // was a drag

    // With a power selected: left click casts it on the tile under the cursor,
    // right click puts the power away.
    const tool = powerBar.selected;
    if (tool !== 'shape') {
        if (e.button === 2) {
            selectTool('shape');
            return;
        }
        const tile = e.button === 0 ? picker.pickTile(e.clientX, e.clientY) : null;
        if (!tile) return;
        const cast = world.castPower(PLAYER, tool, tile.x, tile.y);
        // Casts happen between ticks, so show the cast's effect now rather than after the next tick.
        const castEvent = world.events.at(-1);
        if (cast.ok && castEvent?.kind === 'power') effects.add(world, castEvent);
        if (cast.ok) selectTool('shape'); // one cast per selection, so mana isn't spent by accident
        else if (cast.reason === 'mana') hud.flashNotEnoughMana();
        return;
    }

    const corner = picker.pick(e.clientX, e.clientY);
    if (!corner) return;
    const action = e.button === 0 ? 'raise' : e.button === 2 ? 'lower' : null;
    if (!action) return;
    // Costs mana; refused when there isn't enough.
    const result = world.terraform(corner.x, corner.y, action);
    if (!result.ok) hud.flashNotEnoughMana();
    // The land mesh redraws itself in the frame loop once the heightmap changes.
});

// --- Powers --------------------------------------------------------------
// Pick a tool with the bar or its key (1 shape, 2 beacon, ...; Esc back to shaping).
const keyMap = loadKeyMap();
const keyLabel = (action: Action): string => {
    const code = [...keyMap].find(([, a]) => a === action)?.[0] ?? '';
    return code.replace(/^Digit|^Key/, '').replace('Escape', 'Esc') || '—';
};
const powerBar = new PowerBar((tool) => selectTool(tool), keyLabel);
function selectTool(tool: Tool): void {
    powerBar.select(tool);
    canvas.style.cursor = tool === 'shape' ? '' : 'crosshair';
}
window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e)) return;
    const action = keyMap.get(e.code);
    const tool = action ? toolForAction(action) : null;
    if (tool) selectTool(tool);
});

const beaconView = new BeaconView();
scene.add(beaconView.object);

function resize(): void {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

let drawnLandVersion = heightmap.version;
let drawnSwampVersion = world.swampVersion;
let lastFrame = performance.now();
renderer.setAnimationLoop((now) => {
    const elapsed = (now - lastFrame) / 1000;
    lastFrame = now;
    // Once one tribe is left the world freezes and the result card is shown;
    // the camera still works so you can look over the island.
    if (!gameOver.visible) {
        simLoop.advance(elapsed); // has its own cap on catch-up ticks
        const outcome = world.outcome();
        if (outcome.over) {
            gameOver.show(outcome, outcome.winner === null ? 0 : world.populationOf(outcome.winner));
        }
    }
    // Redraw the land whenever anyone (you, a rival god, a power) has changed it.
    if (heightmap.version !== drawnLandVersion || world.swampVersion !== drawnSwampVersion) {
        terrain.update(heightmap, (tx, ty) => world.isSwamp(tx, ty));
        drawnLandVersion = heightmap.version;
        drawnSwampVersion = world.swampVersion;
    }
    walkerView.update(world, simLoop.alpha);
    buildingView.update(world);
    hud.update(world, now);
    powerBar.updateAffordable(world.mana);
    beaconView.update(world, now / 1000);
    effects.update(Math.min(elapsed, 0.1));
    alertFeed.update(now);
    scriptPanel.update(now);
    keyboardCamera.update(Math.min(elapsed, 0.1)); // cap so a stalled tab doesn't jump the camera
    controls.update();
    updateHover();
    renderer.render(scene, camera);
});
