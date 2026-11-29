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
        this.root.hidden = false;
        (this.root.querySelector('.menu-start') as HTMLButtonElement).focus();
    }

    hide(): void {
        this.root.hidden = true;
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
