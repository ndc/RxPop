import type { World } from '../sim/world';
import { MAX_MANA } from '../sim/mana';
import { PLAYER, type TribeId } from '../sim/tribe';
import { tribeCss } from '../render/paint';

/** How often the numbers are refreshed, in ms. More often is wasted work. */
const REFRESH_MS = 200;

/**
 * Plain-HTML overlay in the top-left corner: the player's population,
 * buildings, walkers and mana bar, then one compact line per rival tribe.
 * It ignores the mouse, so clicks go straight to the map.
 */
export class Hud {
    private readonly root: HTMLElement;
    private readonly population: HTMLElement;
    private readonly buildings: HTMLElement;
    private readonly walkers: HTMLElement;
    private readonly manaBar: HTMLElement;
    private readonly manaFill: HTMLElement;
    private readonly manaText: HTMLElement;
    private readonly rivals: HTMLElement;
    private readonly rivalRows = new Map<TribeId, HTMLElement>();
    private lastRefresh = -Infinity;

    /** @param caption a small line at the bottom, e.g. the seed and map size */
    constructor(parent: HTMLElement = document.body, caption = '') {
        this.root = document.createElement('div');
        this.root.className = 'hud';
        this.root.innerHTML = `
            <div class="hud-row"><span>Population</span><b data-id="population">0</b></div>
            <div class="hud-row"><span>Buildings</span><b data-id="buildings">0</b></div>
            <div class="hud-row"><span>Walkers</span><b data-id="walkers">0</b></div>
            <div class="hud-mana" data-id="manaBar">
                <div class="hud-mana-fill" data-id="manaFill"></div>
                <div class="hud-mana-text" data-id="manaText">Mana</div>
            </div>
            <div class="hud-rivals" data-id="rivals"></div>
            <div class="hud-caption" data-id="caption"></div>`;
        parent.appendChild(this.root);

        const find = (id: string): HTMLElement => this.root.querySelector(`[data-id="${id}"]`) as HTMLElement;
        this.population = find('population');
        this.buildings = find('buildings');
        this.walkers = find('walkers');
        this.manaBar = find('manaBar');
        this.manaFill = find('manaFill');
        this.manaText = find('manaText');
        this.rivals = find('rivals');
        find('caption').textContent = caption;
    }

    /** Refresh from the world, at most every REFRESH_MS. `now` is in ms. */
    update(world: World, now: number): void {
        if (now - this.lastRefresh < REFRESH_MS) return;
        this.lastRefresh = now;

        this.population.textContent = String(world.populationOf(PLAYER));
        this.buildings.textContent = String(world.buildings.filter((b) => b.tribe === PLAYER).length);
        this.walkers.textContent = String(world.walkers.filter((w) => w.tribe === PLAYER).length);

        const mana = world.tribes[PLAYER].mana;
        this.manaFill.style.width = `${(mana / MAX_MANA) * 100}%`;
        this.manaText.textContent = `Mana ${Math.floor(mana)} / ${MAX_MANA}`;

        for (const tribe of world.tribes) {
            if (tribe.id === PLAYER) continue;
            this.rivalRow(tribe.id).innerHTML =
                `<span><i style="background:${tribeCss(tribe.id)}"></i>Rival</span>` +
                `<b>${world.populationOf(tribe.id)} people · ${Math.floor(tribe.mana)} mana</b>`;
        }
    }

    /** Briefly flash the mana bar red: an action was refused for lack of mana. */
    flashNotEnoughMana(): void {
        this.manaBar.classList.remove('denied');
        void this.manaBar.offsetWidth; // restart the animation if it is already running
        this.manaBar.classList.add('denied');
    }

    private rivalRow(tribe: TribeId): HTMLElement {
        let row = this.rivalRows.get(tribe);
        if (!row) {
            row = document.createElement('div');
            row.className = 'hud-row hud-rival';
            this.rivals.appendChild(row);
            this.rivalRows.set(tribe, row);
        }
        return row;
    }
}
