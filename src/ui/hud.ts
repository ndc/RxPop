import type { World } from '../sim/world';
import { MAX_MANA } from '../sim/mana';

/** How often the numbers are refreshed, in ms. More often is wasted work. */
const REFRESH_MS = 200;

/**
 * Plain-HTML overlay in the top-left corner: population, buildings, walkers
 * and a mana bar. It ignores the mouse, so clicks go straight to the map.
 */
export class Hud {
    private readonly root: HTMLElement;
    private readonly population: HTMLElement;
    private readonly buildings: HTMLElement;
    private readonly walkers: HTMLElement;
    private readonly manaBar: HTMLElement;
    private readonly manaFill: HTMLElement;
    private readonly manaText: HTMLElement;
    private lastRefresh = -Infinity;

    constructor(parent: HTMLElement = document.body) {
        this.root = document.createElement('div');
        this.root.className = 'hud';
        this.root.innerHTML = `
            <div class="hud-row"><span>Population</span><b data-id="population">0</b></div>
            <div class="hud-row"><span>Buildings</span><b data-id="buildings">0</b></div>
            <div class="hud-row"><span>Walkers</span><b data-id="walkers">0</b></div>
            <div class="hud-mana" data-id="manaBar">
                <div class="hud-mana-fill" data-id="manaFill"></div>
                <div class="hud-mana-text" data-id="manaText">Mana</div>
            </div>`;
        parent.appendChild(this.root);

        const find = (id: string): HTMLElement => this.root.querySelector(`[data-id="${id}"]`) as HTMLElement;
        this.population = find('population');
        this.buildings = find('buildings');
        this.walkers = find('walkers');
        this.manaBar = find('manaBar');
        this.manaFill = find('manaFill');
        this.manaText = find('manaText');
    }

    /** Refresh from the world, at most every REFRESH_MS. `now` is in ms. */
    update(world: World, now: number): void {
        if (now - this.lastRefresh < REFRESH_MS) return;
        this.lastRefresh = now;

        this.population.textContent = String(world.population);
        this.buildings.textContent = String(world.buildings.length);
        this.walkers.textContent = String(world.walkers.length);

        const mana = Math.floor(world.mana);
        this.manaFill.style.width = `${(world.mana / MAX_MANA) * 100}%`;
        this.manaText.textContent = `Mana ${mana} / ${MAX_MANA}`;
    }

    /** Briefly flash the mana bar red: an action was refused for lack of mana. */
    flashNotEnoughMana(): void {
        this.manaBar.classList.remove('denied');
        void this.manaBar.offsetWidth; // restart the animation if it is already running
        this.manaBar.classList.add('denied');
    }
}
