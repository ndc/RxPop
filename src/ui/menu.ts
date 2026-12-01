import { SaveSlots, type SlotSummary, describeSlot } from '../save/slots';
import type { Controller } from '../sim/tribe';
import type { Persona } from '../scripts';
import { MAP_KINDS, MAP_KIND_LABELS, type MapKind, isMapKind } from '../sim/mapKinds';
import { SCRIPT_STORAGE_KEY } from './scriptPanel';
import { HelpPanel, hasSeenHelp, keyLabelFrom } from './helpPanel';
import { loadKeyMap } from '../input/keybindings';

/** What the player picked on the start menu. */
export interface MenuChoice {
    mapSize: number;
    /** The shape of the land (Random is already resolved to one shape). */
    mapKind: MapKind;
    seed: number;
    /** A built-in persona, or CUSTOM_RIVAL when the rival plays `rivalScript`. */
    rivalPersona: string;
    /** The rival's script, when the player wrote one (rivalPersona is then CUSTOM_RIVAL). */
    rivalScript?: string;
    /** Your own script, when it plays your tribe from the first tick (script vs script). */
    playerScript?: string;
}

/** Who plays your tribe: you, or your script from the first tick. Your clicks work either way. */
export function playerController(choice: Pick<MenuChoice, 'playerScript'>): Controller {
    return choice.playerScript !== undefined ? { kind: 'script', source: choice.playerScript } : { kind: 'human' };
}

/** The rival option that plays the player's own script instead of a persona. */
export const CUSTOM_RIVAL = 'custom';
/** localStorage key holding the last custom rival script. */
export const RIVAL_SCRIPT_STORAGE_KEY = 'rivalScript';

/** Who plays the rival for a menu choice: a persona, or the player's script. */
export function rivalController(choice: Pick<MenuChoice, 'rivalPersona' | 'rivalScript'>): Controller {
    return choice.rivalScript !== undefined
        ? { kind: 'script', source: choice.rivalScript }
        : { kind: 'ai', persona: choice.rivalPersona };
}

/** Where the custom rival script is kept: localStorage in the game, a fake in tests. */
export interface ScriptStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

function defaultStorage(): ScriptStorage | null {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null; // storage blocked
    }
}

function loadScript(key: string, storage: ScriptStorage | null): string | null {
    try {
        return storage?.getItem(key) ?? null;
    } catch {
        return null;
    }
}

/** The last custom rival script, or null if none was kept (or storage is blocked). */
export function loadRivalScript(storage = defaultStorage()): string | null {
    return loadScript(RIVAL_SCRIPT_STORAGE_KEY, storage);
}

/** The script in your own script panel, or null if none was kept. */
export function loadPanelScript(storage = defaultStorage()): string | null {
    return loadScript(SCRIPT_STORAGE_KEY, storage);
}

export function saveRivalScript(source: string, storage = defaultStorage()): void {
    try {
        storage?.setItem(RIVAL_SCRIPT_STORAGE_KEY, source);
    } catch {
        // storage blocked or full: the script just isn't remembered
    }
}

/**
 * The sizes the menu offers. 192 is the largest that still plays smoothly;
 * above it, redrawing the land after each change hitches (docs/performance.md).
 */
export const MAP_SIZES: ReadonlyArray<{ label: string; size: number }> = [
    { label: 'Small', size: 32 },
    { label: 'Normal', size: 48 },
    { label: 'Large', size: 64 },
    { label: 'Huge', size: 128 },
    { label: 'Giant', size: 192 },
];

const MAX_SEED = 999_999;

/**
 * Dev builds only: `?mapSize=N` (16 to 512) plays a map of any size instead of
 * the menu's, for measuring how big a map can be (docs/performance.md).
 */
function devMapSize(): number | null {
    if (!import.meta.env.DEV) return null;
    const size = Number(new URLSearchParams(location.search).get('mapSize'));
    return Number.isInteger(size) && size >= 16 && size <= 512 ? size : null;
}

/** The Land menu option that lets the seed pick the shape. */
export const RANDOM_MAP_KIND = 'random';

/** The shape for a Land menu value: the one picked, or for Random, one the seed picks (so a seed always gives the same map). */
export function resolveMapKind(value: string, seed: number): MapKind {
    return isMapKind(value) ? value : MAP_KINDS[seed % MAP_KINDS.length];
}

/** The rival menu's built-in options, in the order given, each with how it plays, and `selected` picked. */
export function personaOptions(personas: readonly Persona[], selected: string): string {
    return personas
        .map((p) => `<option value="${p.name}"${p.name === selected ? ' selected' : ''}>${p.label}: ${p.style}</option>`)
        .join('');
}

/** A fresh random seed. (UI only: the game itself never uses Math.random.) */
export function randomSeed(): number {
    return 1 + Math.floor(Math.random() * MAX_SEED);
}

/**
 * The title card: pick a map size and shape, a seed and the rival (a persona, or a
 * script of your own), then start. The same seed, size and rival always give the same island and the
 * same rival behaviour, so a good game can be replayed. The menu keeps the
 * last choices when it comes back after a game.
 */
export class StartMenu {
    private readonly root: HTMLElement;
    private readonly size: HTMLSelectElement;
    private readonly land: HTMLSelectElement;
    private readonly seed: HTMLInputElement;
    private readonly persona: HTMLSelectElement;
    private readonly rivalScript: HTMLTextAreaElement;
    private readonly player: HTMLSelectElement;
    private readonly example: string;
    private readonly help: HelpPanel;

    constructor(
        /** Built-in rivals, and the one picked at the start. */
        rivals: { personas: readonly Persona[]; selected: string },
        /** The script a custom rival starts as (and "Load example" brings back). */
        example: string,
        private readonly onStart: (choice: MenuChoice) => void,
        private readonly onLoad: (slot: number) => void = () => {},
        private readonly slots = new SaveSlots(),
        parent: HTMLElement = document.body,
    ) {
        this.root = document.createElement('div');
        this.root.className = 'menu';
        this.root.hidden = true;
        this.root.innerHTML = `
            <form class="menu-card">
                <h1>RxPop</h1>
                <p class="menu-tagline">Shape the land. Grow your people. Outlast the rival god.</p>
                <button type="button" class="menu-help" data-id="help">❔ How to play</button>
                <label>Island
                    <select data-id="size">
                        ${MAP_SIZES.map((s) => `<option value="${s.size}">${s.label} (${s.size}×${s.size})</option>`).join('')}
                    </select>
                </label>
                <label>Land
                    <select data-id="land">
                        <option value="${RANDOM_MAP_KIND}">Random (the seed picks)</option>
                        ${MAP_KINDS.map((k) => `<option value="${k}">${MAP_KIND_LABELS[k]}</option>`).join('')}
                    </select>
                </label>
                <label>Seed
                    <span class="menu-seed">
                        <input data-id="seed" type="number" min="1" max="${MAX_SEED}" step="1" required>
                        <button type="button" data-id="reroll" title="New random seed">🎲</button>
                    </span>
                </label>
                <label>You
                    <select data-id="player">
                        <option value="human">Play with mouse and keyboard</option>
                        <option value="script">Your script plays from the start</option>
                    </select>
                </label>
                <label>Rival
                    <select data-id="persona">
                        ${personaOptions(rivals.personas, rivals.selected)}
                        <option value="${CUSTOM_RIVAL}">Custom script…</option>
                    </select>
                </label>
                <div class="menu-rival-script" data-id="rival-script-box" hidden>
                    <textarea class="sp-editor" data-id="rival-script" spellcheck="false" wrap="off"
                        aria-label="Rival script source"></textarea>
                    <div class="menu-rival-actions">
                        <span>The rival's god plays this script, sandboxed like yours.</span>
                        <button type="button" data-id="rival-example">Load example</button>
                    </div>
                </div>
                <button type="submit" class="menu-start">Start</button>
                <div class="menu-status" data-id="status" role="status"></div>
                <div class="menu-saves" data-id="saves"></div>
            </form>`;
        parent.appendChild(this.root);
        this.help = new HelpPanel(keyLabelFrom(loadKeyMap()), parent);

        const find = <T extends HTMLElement>(id: string): T => this.root.querySelector(`[data-id="${id}"]`) as T;
        this.size = find<HTMLSelectElement>('size');
        this.land = find<HTMLSelectElement>('land');
        this.seed = find<HTMLInputElement>('seed');
        this.persona = find<HTMLSelectElement>('persona');
        this.rivalScript = find<HTMLTextAreaElement>('rival-script');
        this.player = find<HTMLSelectElement>('player');
        this.example = example;
        this.rivalScript.value = loadRivalScript() ?? example;
        this.rivalScript.addEventListener('input', () => saveRivalScript(this.rivalScript.value));
        find('rival-example').addEventListener('click', () => {
            this.rivalScript.value = example;
            saveRivalScript(example);
        });
        const scriptBox = find('rival-script-box');
        this.persona.addEventListener('change', () => { scriptBox.hidden = this.persona.value !== CUSTOM_RIVAL; });
        this.size.value = '48';
        this.seed.value = String(randomSeed());
        find('help').addEventListener('click', () => this.help.open());
        find('reroll').addEventListener('click', () => { this.seed.value = String(randomSeed()); });
        this.root.querySelector('form')!.addEventListener('submit', (e) => {
            e.preventDefault();
            this.onStart(this.choice());
        });
    }

    show(): void {
        this.renderSaves();
        this.root.hidden = false;
        (this.root.querySelector('.menu-start') as HTMLButtonElement).focus();
        if (!hasSeenHelp()) this.help.open(); // first visit: show how to play
    }

    hide(): void {
        this.root.hidden = true;
        this.help.close();
    }

    /** A short message under Start, e.g. "Loading…"; empty to clear. Start is disabled while it shows. */
    setStatus(text: string): void {
        (this.root.querySelector('[data-id="status"]') as HTMLElement).textContent = text;
        (this.root.querySelector('.menu-start') as HTMLButtonElement).disabled = text !== '';
    }

    /** "Continue" buttons for every saved game. Running scripts restart when a game is loaded. */
    private renderSaves(): void {
        const box = this.root.querySelector('[data-id="saves"]') as HTMLElement;
        const saved = this.slots.list().filter((s): s is SlotSummary => s !== null);
        box.hidden = saved.length === 0;
        box.innerHTML = saved.length ? '<div class="menu-saves-title">Continue a saved game</div>' : '';
        for (const s of saved) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'menu-load';
            button.innerHTML = `<b>Slot ${s.slot}</b><span>${describeSlot(s)}</span>`;
            button.title = 'Scripts restart when a game is loaded';
            button.addEventListener('click', () => this.onLoad(s.slot));
            box.appendChild(button);
        }
    }

    private choice(): MenuChoice {
        const typed = Math.round(Number(this.seed.value));
        const seed = Number.isFinite(typed) && typed >= 1 ? Math.min(typed, MAX_SEED) : randomSeed();
        const custom = this.persona.value === CUSTOM_RIVAL;
        return {
            mapSize: devMapSize() ?? Number(this.size.value),
            mapKind: resolveMapKind(this.land.value, seed),
            seed,
            rivalPersona: this.persona.value,
            ...(custom ? { rivalScript: this.rivalScript.value } : {}),
            // Your script is the one in your script panel (kept in the browser), or the example.
            ...(this.player.value === 'script' ? { playerScript: loadPanelScript() ?? this.example } : {}),
        };
    }
}
