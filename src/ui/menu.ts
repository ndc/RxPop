import { SaveSlots, type SlotSummary, describeSlot } from '../save/slots';

/** What the player picked on the start menu. */
export interface MenuChoice {
    mapSize: number;
    seed: number;
    rivalPersona: string;
}

export const MAP_SIZES: ReadonlyArray<{ label: string; size: number }> = [
    { label: 'Small', size: 32 },
    { label: 'Normal', size: 48 },
    { label: 'Large', size: 64 },
];

const MAX_SEED = 999_999;

/** A fresh random seed. (UI only: the game itself never uses Math.random.) */
export function randomSeed(): number {
    return 1 + Math.floor(Math.random() * MAX_SEED);
}

/**
 * The title card: pick a map size, a seed and the rival's persona, then
 * start. The same seed, size and rival always give the same island and the
 * same rival behaviour, so a good game can be replayed. The menu keeps the
 * last choices when it comes back after a game.
 */
export class StartMenu {
    private readonly root: HTMLElement;
    private readonly size: HTMLSelectElement;
    private readonly seed: HTMLInputElement;
    private readonly persona: HTMLSelectElement;

    constructor(
        personas: string[],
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
                <h1>Terraform Gods</h1>
                <p class="menu-tagline">Shape the land. Grow your people. Outlast the rival god.</p>
                <label>Island
                    <select data-id="size">
                        ${MAP_SIZES.map((s) => `<option value="${s.size}">${s.label} (${s.size}×${s.size})</option>`).join('')}
                    </select>
                </label>
                <label>Seed
                    <span class="menu-seed">
                        <input data-id="seed" type="number" min="1" max="${MAX_SEED}" step="1" required>
                        <button type="button" data-id="reroll" title="New random seed">🎲</button>
                    </span>
                </label>
                <label>Rival
                    <select data-id="persona">
                        ${personas.map((p) => `<option value="${p}">${capitalise(p)}</option>`).join('')}
                    </select>
                </label>
                <button type="submit" class="menu-start">Start</button>
                <div class="menu-status" data-id="status" role="status"></div>
                <div class="menu-saves" data-id="saves"></div>
            </form>`;
        parent.appendChild(this.root);

        const find = <T extends HTMLElement>(id: string): T => this.root.querySelector(`[data-id="${id}"]`) as T;
        this.size = find<HTMLSelectElement>('size');
        this.seed = find<HTMLInputElement>('seed');
        this.persona = find<HTMLSelectElement>('persona');
        this.size.value = '48';
        this.seed.value = String(randomSeed());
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
    }

    hide(): void {
        this.root.hidden = true;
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
        const seed = Math.round(Number(this.seed.value));
        return {
            mapSize: Number(this.size.value),
            seed: Number.isFinite(seed) && seed >= 1 ? Math.min(seed, MAX_SEED) : randomSeed(),
            rivalPersona: this.persona.value,
        };
    }
}

function capitalise(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}
