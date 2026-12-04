import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MAP_KIND_LABELS, type MapKind } from './sim/mapgen';
import { type Outcome, World } from './sim/world';
import { PLAYER, RIVAL, type TribeId } from './sim/tribe';
import { newGameWorld } from './sim/newGame';
import { FixedStepLoop } from './sim/gameLoop';
import { terraformCost } from './sim/mana';
import { POWER_COSTS } from './sim/powers';
import { type AppliedCommand, type PlayerCommand, applyCommand } from './sim/playerCommands';
import { ScriptRunner } from './script/runner';
import { PERSONA_SCRIPTS, controllerSource } from './scripts';
import { SEABED_COLOUR, TerrainMesh } from './render/terrainMesh';
import { createWater } from './render/water';
import { WalkerView } from './render/walkerView';
import { BuildingView } from './render/buildingView';
import { EffectsView } from './render/effects';
import { BeaconView } from './render/beaconView';
import { Hud } from './ui/hud';
import { GameOverScreen } from './ui/gameOver';
import { PowerBar, type Tool, toolForAction } from './ui/powerBar';
import { AlertFeed, alertsFor } from './ui/alerts';
import { ScriptPanel } from './ui/scriptPanel';
import { playerController, rivalController } from './ui/menu';
import { Minimap } from './ui/minimap';
import { Sfx } from './audio/sfx';
import type { WorldSnapshot } from './sim/snapshot';
import { SaveSlots } from './save/slots';
import { SaveDialog } from './ui/saveDialog';
import { HelpPanel, keyLabelFrom } from './ui/helpPanel';
import type { GameEvent } from './sim/world';
import { isTyping, loadKeyMap } from './input/keybindings';
import { CornerMarker, TerrainPicker } from './input/terrainPicker';
import { KeyboardCamera } from './input/keyboardCamera';
import { devPerf } from './devPerf';
import type { OnlineSession, SessionEnd } from './net/session';

export interface GameOptions {
    /** Tiles along each side of the island. */
    mapSize: number;
    /** Shape of the land. Saves from before shapes existed have none: they were continents. */
    mapKind?: MapKind;
    /** Seed for the island and every random choice in the game. */
    seed: number;
    /** Persona of the computer rival (a script in src/scripts), or CUSTOM_RIVAL. */
    rivalPersona: string;
    /** The rival's own script, when the player wrote one (see StartMenu). */
    rivalScript?: string;
    /** Your own script, when it plays your tribe from the first tick (see StartMenu). */
    playerScript?: string;
    /** Called when the player asks to play again from the result card. */
    onPlayAgain: () => void;
    /** Carry on a saved game instead of starting a new island (scripts restart). */
    snapshot?: WorldSnapshot;
    /** The tribe you play; PLAYER (tribe 0) unless an online game gave you another. */
    localTribe?: TribeId;
    /**
     * An online game: its connection, already started (pass its starting
     * snapshot as `snapshot` and its tribe as `localTribe`). The game closes it on dispose.
     */
    online?: OnlineSession;
}

const SKY = 0x9cc8e8;
/** A press and release that moved less than this is a click, not a camera drag. */
const CLICK_MAX_MOVE_PX = 5;
/** Game speeds to step through with [ and ] (1 = normal: 10 ticks per second). */
const SPEEDS = [0.25, 0.5, 1, 2, 4];

/**
 * One game: its world, the 3D scene and camera, the on-screen UI and all
 * input handling. `start()` runs it on the shared renderer; `dispose()`
 * removes every trace (UI, listeners, GPU resources, scripts), so a new game
 * can start on the same page.
 */
/** The page's one WebGL renderer; every game draws with it. */
export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    return renderer;
}

export class Game {
    readonly world: World;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    private readonly controls: OrbitControls;
    private readonly keyboardCamera: KeyboardCamera;
    private readonly simLoop: FixedStepLoop;
    /** Holds every HTML element this game adds, so dispose can remove them all at once. */
    private readonly ui = document.createElement('div');
    /** Aborting removes every DOM listener this game added. */
    private readonly listeners = new AbortController();
    /** Every god script of this game, each in its own sandbox; it also runs the ticks. */
    private readonly scripts: ScriptRunner;
    private disposed = false;

    private readonly terrain: TerrainMesh;
    private readonly walkerView = new WalkerView();
    private readonly buildingView = new BuildingView();
    private readonly effects: EffectsView;
    /** Your tribe: the one this screen plays and shows as yours (tribe 0 unless an online game says otherwise). */
    private readonly you: TribeId;
    /** The tribe whose script the rival panel shows. */
    private readonly rival: TribeId;
    private readonly beaconView = new BeaconView();
    private readonly picker: TerrainPicker;
    private readonly marker: CornerMarker;
    private readonly hud: Hud;
    private readonly powerBar: PowerBar;
    private readonly alertFeed: AlertFeed;
    private readonly scriptPanel: ScriptPanel;
    private readonly rivalPanel: ScriptPanel;
    private readonly gameOver: GameOverScreen;
    private readonly minimap: Minimap;
    private readonly sfx = new Sfx();
    private readonly saveDialog: SaveDialog;
    private readonly help: HelpPanel;
    /** Whether the game was paused before the help opened, so closing it restores that. */
    private pausedBeforeHelp = false;

    private press: { x: number; y: number; button: number } | null = null;
    /** Where the mouse is over the map, or null. */
    private cursor: { x: number; y: number } | null = null;
    private drawnLandVersion: number;
    private drawnSwampVersion: number;
    private lastFrame = 0;

    constructor(
        private readonly renderer: THREE.WebGLRenderer,
        private readonly canvas: HTMLCanvasElement,
        readonly options: GameOptions,
    ) {
        const { mapSize, seed } = options;
        const mapKind = options.mapKind ?? 'continent';
        this.ui.className = 'game-ui';
        document.body.appendChild(this.ui);

        // --- Scene -------------------------------------------------------------
        this.scene.background = new THREE.Color(SKY);
        this.scene.fog = new THREE.Fog(SKY, mapSize * 1.5, mapSize * 3.5);
        this.scene.add(new THREE.HemisphereLight(0xdfefff, 0x3a4a2a, 0.9));
        const sun = new THREE.DirectionalLight(0xfff2d8, 1.8);
        sun.position.set(mapSize * 0.4, mapSize, mapSize * 0.25);
        this.scene.add(sun);

        // --- World -------------------------------------------------------------
        // A new island from the seed (each tribe a cluster of walkers at opposite ends),
        // or a saved game carried on exactly where it was, or an online game's start.
        const fresh = options.snapshot
            ? null
            : newGameWorld(mapKind, mapSize, seed, [playerController(options), rivalController(options)]);
        this.world = fresh?.world ?? World.fromSnapshot(options.snapshot!);
        const world = this.world;
        this.you = options.localTribe ?? PLAYER;
        if (!world.tribes[this.you]) throw new RangeError(`no tribe ${this.you}`);
        this.rival = world.tribes.find((t) => t.id !== this.you)?.id ?? RIVAL;
        this.effects = new EffectsView(this.you);
        this.terrain = new TerrainMesh(world.heightmap);
        this.scene.add(this.terrain.mesh, createWater(mapSize, SEABED_COLOUR));
        this.scene.add(this.walkerView.object, this.buildingView.object, this.effects.object, this.beaconView.object);
        this.drawnLandVersion = world.heightmap.version;
        this.drawnSwampVersion = world.swampVersion;

        // The camera starts on your people.
        let home = { tx: mapSize / 2, ty: mapSize / 2 };
        if (fresh) {
            home = fresh.starts[this.you] ?? home;
        } else {
            const mine = world.buildings.find((b) => b.tribe === this.you) ?? world.walkers.find((w) => w.tribe === this.you);
            if (mine) home = 'tx' in mine ? { tx: mine.tx, ty: mine.ty } : { tx: mine.tileX, ty: mine.tileY };
        }

        // Computer-controlled tribes are played by god scripts (src/scripts), each
        // in its own sandbox. A tick waits for every script to answer.
        this.scripts = new ScriptRunner(world);
        void this.scripts.startControllerScripts();

        // Each tick's events become short visual effects and, where they matter to you, alerts.
        // Online, the ticks are the server's: run each as it arrives, and wait when none has.
        const online = options.online;
        this.simLoop = new FixedStepLoop(online
            ? () => {
                if (online.advance(world) === 0) return false;
                this.afterTick();
                return undefined;
            }
            : () => {
                const started = performance.now();
                return this.scripts.step().then(() => {
                    devPerf?.tickDone(performance.now() - started);
                    if (!this.disposed) this.afterTick();
                });
            });

        // --- Camera --------------------------------------------------------------
        // Start looking at the player's own people (Home returns here).
        const lookAt = this.tileCentre(home.tx, home.ty);
        this.camera.position.copy(lookAt).add(new THREE.Vector3(0, 18, 18));
        this.controls = new OrbitControls(this.camera, canvas);
        this.controls.target.copy(lookAt);
        this.controls.enableDamping = true;
        this.controls.screenSpacePanning = false; // pan slides across the ground plane
        this.controls.minPolarAngle = 0.25; // not quite straight down
        this.controls.maxPolarAngle = 1.2; // never down at the horizon
        this.controls.minDistance = 8;
        this.controls.maxDistance = mapSize * 1.6;
        // Keep the orbit target over the map so you can't pan off into the ocean.
        this.controls.addEventListener('change', this.clampCamera);
        this.controls.update();
        this.keyboardCamera = new KeyboardCamera(this.camera, this.controls);

        // --- UI ------------------------------------------------------------------
        // The HUD and the script panel stack in one column, so neither covers the other.
        const leftColumn = document.createElement('div');
        leftColumn.className = 'left-column';
        this.ui.appendChild(leftColumn);
        const scripted = world.tribes[this.you].controller.kind === 'script' ? ' · you: script' : '';
        const versus = online ? `online game ${online.code ?? ''}` : `rival: ${options.rivalPersona}${scripted}`;
        this.hud = new Hud(leftColumn, `${MAP_KIND_LABELS[mapKind]} ${mapSize}×${mapSize} · seed ${seed} · ${versus}`, {
            togglePause: () => this.togglePause(),
            slower: () => this.changeSpeed(-1),
            faster: () => this.changeSpeed(1),
            toggleMute: () => this.toggleMute(),
            openSave: () => { if (!online) this.saveDialog.open(); },
            openHelp: () => this.openHelp(),
        }, this.you);
        this.hud.showMuted(this.sfx.muted);
        this.alertFeed = new AlertFeed((tx, ty) => this.focusOn(tx, ty), this.ui);
        // You can script your own god too; the panel starts with the builder as an example.
        // If your script plays from the start, the panel shows the script it is playing.
        this.scriptPanel = new ScriptPanel(world.god(this.you), this.scripts.forTribe(this.you), PERSONA_SCRIPTS.builder, leftColumn, {
            initialSource: controllerSource(world.tribes[this.you].controller) ?? undefined,
            onOpen: () => this.rivalPanel.collapse(),
        });
        // The rival's script, its log, and Stop / Restart: watch it think, or change how it plays.
        // An edit lasts for this session; a saved game keeps the script the rival started with.
        const rivalSource = controllerSource(world.tribes[this.rival].controller) ?? '';
        this.rivalPanel = new ScriptPanel(world.god(this.rival), this.scripts.forTribe(this.rival), rivalSource, leftColumn, {
            toggleLabel: '⟨/⟩ Rival',
            title: 'The rival\'s script',
            storageKey: null,
            exampleLabel: 'Reset',
            onOpen: () => this.scriptPanel.collapse(),
        });
        this.gameOver = new GameOverScreen(() => options.onPlayAgain(), this.ui);
        this.minimap = new Minimap(mapSize, (tx, ty) => this.focusOn(tx, ty), this.ui);
        this.saveDialog = new SaveDialog((slot) => this.save(slot), new SaveSlots(), this.ui);
        const keyMap = loadKeyMap();
        const keyLabel = keyLabelFrom(keyMap);
        this.powerBar = new PowerBar((tool) => this.selectTool(tool), keyLabel, this.ui);
        // How to play: the game pauses while it is open, and goes back to how it was on close.
        this.help = new HelpPanel(keyLabel, this.ui, {
            signal: this.listeners.signal,
            onClose: () => this.setPaused(this.pausedBeforeHelp),
        });

        // Online: both players share one clock, so nobody can pause, change speed or save,
        // and no scripts run (a script acting on your copy alone would split it from the server's).
        if (online) {
            this.scriptPanel.hide();
            this.rivalPanel.hide();
            this.hud.hideClockControls();
            online.listener = { end: (why) => this.onlineEnded(why) };
            if (online.ended) this.onlineEnded(online.ended);
        }

        // --- Input ---------------------------------------------------------------
        this.picker = new TerrainPicker(this.camera, canvas, this.terrain.mesh, world.heightmap);
        this.marker = new CornerMarker(this.ui);
        this.scene.add(this.marker.object);

        const signal = this.listeners.signal;
        canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
        // Browsers only allow sound after a click or key press.
        window.addEventListener('pointerdown', () => this.sfx.unlock(), { signal });
        window.addEventListener('keydown', () => this.sfx.unlock(), { signal });
        canvas.addEventListener('pointerdown', (e) => {
            this.press = { x: e.clientX, y: e.clientY, button: e.button };
        }, { signal });
        canvas.addEventListener('pointermove', (e) => { this.cursor = { x: e.clientX, y: e.clientY }; }, { signal });
        canvas.addEventListener('pointerleave', () => { this.cursor = null; }, { signal });
        canvas.addEventListener('pointerup', (e) => this.onPointerUp(e), { signal });
        // Pick a tool with its key (1 shape, 2 beacon, ...; Esc back to shaping).
        window.addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e)) return;
            const action = keyMap.get(e.code);
            if (action === 'pause') this.togglePause();
            else if (action === 'slower') this.changeSpeed(-1);
            else if (action === 'faster') this.changeSpeed(1);
            else if (action === 'mute') this.toggleMute();
            else if (action === 'command') this.sendCommand('key', this.cursor);
            else if (action === 'help') {
                e.preventDefault(); // F1 would open the browser's own help
                if (this.help.isOpen) this.help.close();
                else this.openHelp();
            }
            const tool = action ? toolForAction(action) : null;
            if (tool) this.selectTool(tool);
        }, { signal });
        window.addEventListener('resize', () => this.resize(), { signal });

        // Dev builds only: expose the world for poking at from the browser console.
        if (import.meta.env.DEV) Object.assign(window, { world, game: this, perf: devPerf });
    }

    /** Start drawing and simulating on the shared renderer. */
    start(): void {
        this.resize();
        this.lastFrame = performance.now();
        this.renderer.setAnimationLoop((now) => this.frame(now));
    }

    /** Stop and remove everything this game created. */
    dispose(): void {
        this.renderer.setAnimationLoop(null);
        this.sfx.dispose();
        this.listeners.abort();
        this.keyboardCamera.dispose();
        this.controls.removeEventListener('change', this.clampCamera);
        this.controls.dispose();
        this.disposed = true;
        if (this.options.online) {
            this.options.online.listener = {};
            this.options.online.close();
        }
        this.scriptPanel.stop();
        this.scripts.stopAll();
        this.ui.remove();
        this.canvas.style.cursor = '';
        this.scene.traverse((object) => {
            const mesh = object as THREE.Mesh;
            mesh.geometry?.dispose();
            const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
            if (Array.isArray(material)) material.forEach((m) => m.dispose());
            else material?.dispose();
        });
    }

    /** Save this game into a slot. Returns false if it couldn't be written. */
    save(slot: number, slots = new SaveSlots()): boolean {
        const { mapSize, mapKind = 'continent', seed, rivalPersona } = this.options;
        // Between ticks, even if one is half done (its scripts still answering).
        return slots.save(slot, { mapSize, mapKind, seed, rivalPersona }, this.scripts.snapshot());
    }

    /** The current result, for the menu or tests. */
    outcome(): Outcome {
        return this.world.outcome();
    }

    private frame(now: number): void {
        const elapsed = (now - this.lastFrame) / 1000;
        this.lastFrame = now;
        const world = this.world;
        const workStarted = performance.now();
        devPerf?.frameGap.add(elapsed * 1000);

        // Once one tribe is left the world freezes and the result card is shown;
        // the camera still works so you can look over the island.
        if (!this.gameOver.visible) {
            this.simLoop.advance(elapsed); // has its own cap on catch-up ticks
            const outcome = world.outcome();
            if (outcome.over) {
                this.gameOver.show(outcome, outcome.winner === null ? 0 : world.populationOf(outcome.winner), this.you);
                if (outcome.winner === this.you) this.sfx.victory();
                else this.sfx.defeat();
            }
        }
        // Redraw the land whenever anyone (you, a rival god, a power) has changed it.
        if (world.heightmap.version !== this.drawnLandVersion || world.swampVersion !== this.drawnSwampVersion) {
            const rebuildStarted = performance.now();
            this.terrain.update(world.heightmap, (tx, ty) => world.isSwamp(tx, ty));
            devPerf?.terrainRebuild.add(performance.now() - rebuildStarted);
            this.drawnLandVersion = world.heightmap.version;
            this.drawnSwampVersion = world.swampVersion;
        }
        this.walkerView.update(world, this.simLoop.alpha);
        this.buildingView.update(world);
        this.hud.update(world, now);
        this.powerBar.updateAffordable(world.tribes[this.you].mana);
        this.beaconView.update(world, now / 1000);
        this.effects.update(Math.min(elapsed, 0.1));
        this.alertFeed.update(now);
        this.scriptPanel.update(now);
        this.rivalPanel.update(now);
        this.minimap.update(world, now, this.viewFootprint());
        this.keyboardCamera.update(Math.min(elapsed, 0.1)); // cap so a stalled tab doesn't jump the camera
        this.controls.update();
        this.updateHover();
        this.renderer.render(this.scene, this.camera);
        devPerf?.frameWork.add(performance.now() - workStarted);
    }

    /**
     * A click (press and release without moving) shapes the land: left raises,
     * right lowers. With a power selected, left click casts it and right click
     * puts it away; with the beacon, left clicking your own flag takes it down.
     * A drag goes to the camera instead.
     */
    private onPointerUp(e: PointerEvent): void {
        const start = this.press;
        this.press = null;
        if (!start || start.button !== e.button) return;
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_MAX_MOVE_PX) return; // was a drag
        const world = this.world;

        // Shift+click: a command for your script, whatever the tool.
        if (e.shiftKey && (e.button === 0 || e.button === 2)) {
            this.sendCommand(e.button === 0 ? 'click' : 'rightClick', { x: e.clientX, y: e.clientY });
            return;
        }

        const tool = this.powerBar.selected;
        if (tool !== 'shape') {
            if (e.button === 2) {
                this.selectTool('shape');
                return;
            }
            const tile = e.button === 0 ? this.picker.pickTile(e.clientX, e.clientY) : null;
            if (!tile) return;
            // The beacon tool on your own flag takes it down, free, even with no mana.
            const beacon = world.tribes[this.you].beacon;
            if (tool === 'beacon' && beacon && beacon.tx === tile.x && beacon.ty === tile.y) {
                this.submit({ kind: 'removeBeacon' });
                this.selectTool('shape');
                return;
            }
            // Refuse a cast you can't afford now, keeping the power selected so you can try again.
            if (world.tribes[this.you].mana < POWER_COSTS[tool]) {
                this.hud.flashNotEnoughMana();
                this.sfx.denied();
                return;
            }
            this.submit({ kind: 'cast', power: tool, tx: tile.x, ty: tile.y });
            this.selectTool('shape'); // one cast per selection, so mana isn't spent by accident
            return;
        }

        const corner = this.picker.pick(e.clientX, e.clientY);
        if (!corner) return;
        const action = e.button === 0 ? 'raise' : e.button === 2 ? 'lower' : null;
        if (!action) return;
        // Costs mana; refused when there isn't enough. The land redraws once it is applied.
        this.submit({ kind: action, x: corner.x, y: corner.y });
    }

    /**
     * Hand a command to the world: it is applied at the start of the next tick
     * (see World.queueCommand), and commandFeedback reports how it went. While
     * paused, ticks don't run, so it is applied straight away instead. Online,
     * it goes to the server, and comes back in a tick like everyone else's.
     */
    private submit(command: PlayerCommand): void {
        const world = this.world;
        if (this.options.online) {
            this.options.online.sendCommand(command);
            return;
        }
        if (!this.simLoop.paused) {
            world.queueCommand(this.you, command);
            return;
        }
        const eventsBefore = world.events.length;
        const applied = applyCommand(world, this.you, command);
        for (const event of world.events.slice(eventsBefore)) {
            if (event.kind === 'power') {
                this.effects.add(world, event);
                this.sfx.power(event.power);
            }
        }
        this.commandFeedback([applied]);
    }

    /** After each tick: its events become effects, pings, sounds and alerts. */
    private afterTick(): void {
        const world = this.world;
        const now = performance.now();
        this.effects.addEvents(world);
        this.minimap.addEvents(world.events, now, this.you);
        this.playSounds(world.events);
        this.commandFeedback(world.appliedCommands);
        for (const alert of alertsFor(world.events, this.you)) this.alertFeed.push(alert, now);
    }

    /** An online game stopped before anyone won: say why on the result card. */
    private onlineEnded(why: SessionEnd): void {
        if (this.disposed || this.gameOver.visible) return;
        if (why.kind === 'left') {
            this.gameOver.showMessage('Victory', 'Your opponent left the game.', true);
            this.sfx.victory();
        } else {
            const reason = why.kind === 'error' ? why.reason : 'the connection to the server was lost';
            this.gameOver.showMessage('Game over', `The online game ended: ${reason}.`, false);
        }
    }

    /** Sounds and warnings for your own commands, once they have been applied. */
    private commandFeedback(applied: readonly AppliedCommand[]): void {
        for (const a of applied) {
            if (a.tribe !== this.you) continue;
            const kind = a.command.kind;
            if ((kind === 'raise' || kind === 'lower') && a.ok && a.cost > 0) this.sfx.shape(kind === 'raise');
            if (kind === 'removeBeacon' && a.ok) this.sfx.shape(false);
            if (!a.ok && a.reason === 'mana') {
                this.hud.flashNotEnoughMana();
                this.sfx.denied();
            }
        }
    }

    /** Tell your god's script `name` about the tile under `at` (see World.issueCommand). */
    private sendCommand(name: string, at: { x: number; y: number } | null): void {
        const tile = at ? this.picker.pickTile(at.x, at.y) : null;
        if (!tile) return;
        this.submit({ kind: 'command', name, tx: tile.x, ty: tile.y });
        const heard = this.scripts.state(this.you) === 'running';
        const text = heard ? `Command "${name}" sent to your script` : `Command "${name}": no script is running to hear it`;
        this.alertFeed.push({ key: `command:${name}`, tone: 'info', text, tx: tile.x, ty: tile.y }, performance.now());
    }

    /** The hovered corner, with what raising and lowering it would cost. Refreshed every frame. */
    private updateHover(): void {
        const map = this.world.heightmap;
        const corner = this.cursor ? this.picker.pick(this.cursor.x, this.cursor.y) : null;
        if (!corner || !this.cursor) {
            this.marker.show(map, null);
            return;
        }
        this.marker.show(map, corner, {
            raise: terraformCost(map, corner.x, corner.y, 'raise'),
            lower: terraformCost(map, corner.x, corner.y, 'lower'),
            mana: this.world.tribes[this.you].mana,
        }, this.cursor);
    }

    /** Sounds for what happened in a tick: fights, drownings, raids that matter to you, and rival powers. */
    private playSounds(events: readonly GameEvent[]): void {
        for (const e of events) {
            if (e.kind === 'fight') this.sfx.fight();
            else if (e.kind === 'drown') this.sfx.drown();
            else if (e.kind === 'power') this.sfx.power(e.power);
            else if (e.kind === 'raid') {
                if (e.defender === this.you) {
                    if (e.result === 'repelled') this.sfx.attacked();
                    else this.sfx.lost();
                } else if (e.attacker === this.you && e.result === 'captured') {
                    this.sfx.captured();
                }
            }
        }
    }

    private toggleMute(): void {
        this.hud.showMuted(this.sfx.toggleMute());
    }

    /** Pause or resume the simulation (the camera and UI keep working). */
    private togglePause(): void {
        this.setPaused(!this.simLoop.paused);
    }

    private setPaused(paused: boolean): void {
        if (this.options.online) return; // the server's clock can't be paused
        this.simLoop.paused = paused;
        this.hud.showSpeed(this.simLoop.speed, this.simLoop.paused);
    }

    /** Show how to play, pausing the game until it is closed. */
    private openHelp(): void {
        if (this.help.isOpen) return;
        this.pausedBeforeHelp = this.simLoop.paused;
        this.setPaused(true);
        this.help.open();
    }

    /** Step the game speed up or down through SPEEDS. */
    private changeSpeed(direction: 1 | -1): void {
        if (this.options.online) return; // the server sets the pace
        const i = SPEEDS.indexOf(this.simLoop.speed);
        this.simLoop.speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + direction))];
        this.hud.showSpeed(this.simLoop.speed, this.simLoop.paused);
    }

    private selectTool(tool: Tool): void {
        this.powerBar.select(tool);
        this.canvas.style.cursor = tool === 'shape' ? '' : 'crosshair';
    }

    /** Slide the camera so it looks at tile (tx, ty), keeping its angle and distance. */
    private focusOn(tx: number, ty: number): void {
        const target = this.tileCentre(tx, ty);
        this.camera.position.add(target.clone().sub(this.controls.target));
        this.controls.target.copy(target);
    }

    /**
     * Where the camera's view meets the ground, as four points in tile coordinates
     * (the screen's corners projected onto sea level), for the minimap's outline.
     */
    private viewFootprint(): Array<{ x: number; y: number }> {
        const half = this.options.mapSize / 2;
        const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const ray = new THREE.Raycaster();
        const hit = new THREE.Vector3();
        return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([nx, ny]) => {
            ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
            if (!ray.ray.intersectPlane(ground, hit)) {
                // Looking above the horizon: use a point far out along the view instead.
                ray.ray.at(this.options.mapSize * 3, hit);
            }
            return { x: hit.x + half, y: hit.z + half };
        });
    }

    private tileCentre(tx: number, ty: number): THREE.Vector3 {
        const half = this.options.mapSize / 2;
        return new THREE.Vector3(tx + 0.5 - half, 0, ty + 0.5 - half);
    }

    private readonly clampCamera = (): void => {
        const half = this.options.mapSize / 2;
        const t = this.controls.target;
        const clampedX = THREE.MathUtils.clamp(t.x, -half, half);
        const clampedZ = THREE.MathUtils.clamp(t.z, -half, half);
        if (clampedX !== t.x || clampedZ !== t.z || t.y !== 0) {
            const shift = new THREE.Vector3(clampedX - t.x, -t.y, clampedZ - t.z);
            t.add(shift);
            this.camera.position.add(shift);
        }
    };

    private resize(): void {
        const w = this.canvas.clientWidth;
        const h = this.canvas.clientHeight;
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
    }
}
