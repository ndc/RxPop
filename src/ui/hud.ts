import type { World } from '../sim/world';
import { MAX_MANA } from '../sim/mana';
import { PLAYER, type TribeId } from '../sim/tribe';
import { tribeCss } from '../render/paint';

/** How often the numbers are refreshed, in ms. More often is wasted work. */
const REFRESH_MS = 200;

/** What the speed buttons do. */
export interface SpeedControls {
    togglePause: () => void;
    toggleMute: () => void;
    openSave: () => void;
    openHelp: () => void;
    slower: () => void;
    faster: () => void;
}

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
    private readonly speedLabel: HTMLElement;
    private readonly pauseButton: HTMLElement;
    private readonly muteButton: HTMLElement;

    /**
     * @param caption a small line at the bottom, e.g. the seed and map size
     * @param you the tribe whose numbers are shown as yours; every other tribe is a rival
     */
    constructor(parent: HTMLElement = document.body, caption = '', controls?: SpeedControls, private readonly you: TribeId = PLAYER) {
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
            <div class="hud-speed" data-id="speedRow">
                <button type="button" data-id="pause" title="Pause (P)">⏸</button>
                <button type="button" data-id="slower" title="Slower ([)">−</button>
                <span data-id="speed">1×</span>
                <button type="button" data-id="faster" title="Faster (])">+</button>
                <button type="button" data-id="mute" class="hud-mute" title="Sound on (M)">🔊</button>
                <button type="button" data-id="save" title="Save game">💾</button>
                <button type="button" data-id="help" title="How to play (?)">❔</button>
            </div>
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
        this.speedLabel = find('speed');
        this.pauseButton = find('pause');
        this.muteButton = find('mute');
        if (controls) {
            this.pauseButton.addEventListener('click', controls.togglePause);
            find('slower').addEventListener('click', controls.slower);
            find('faster').addEventListener('click', controls.faster);
            this.muteButton.addEventListener('click', controls.toggleMute);
            find('save').addEventListener('click', controls.openSave);
            find('help').addEventListener('click', controls.openHelp);
        } else {
            find('speedRow').hidden = true;
        }
    }

    /** Remove pause, speed and save, which an online game can't offer; mute and help stay. */
    hideClockControls(): void {
        for (const id of ['pause', 'slower', 'speed', 'faster', 'save']) {
            (this.root.querySelector(`[data-id="${id}"]`) as HTMLElement).style.display = 'none';
        }
    }

    /** Refresh from the world, at most every REFRESH_MS. `now` is in ms. */
    update(world: World, now: number): void {
        if (now - this.lastRefresh < REFRESH_MS) return;
        this.lastRefresh = now;

        const you = this.you;
        this.population.textContent = String(world.populationOf(you));
        this.buildings.textContent = String(world.buildings.filter((b) => b.tribe === you).length);
        this.walkers.textContent = String(world.walkers.filter((w) => w.tribe === you).length);

        const mana = world.tribes[you].mana;
        this.manaFill.style.width = `${(mana / MAX_MANA) * 100}%`;
        this.manaText.textContent = `Mana ${Math.floor(mana)} / ${MAX_MANA}`;

        for (const tribe of world.tribes) {
            if (tribe.id === you) continue;
            this.rivalRow(tribe.id).innerHTML =
                `<span><i style="background:${tribeCss(tribe.id)}"></i>Rival</span>` +
                `<b>${world.populationOf(tribe.id)} people · ${Math.floor(tribe.mana)} mana</b>`;
        }
    }

    /** Show the game speed, e.g. "2×", or "Paused". */
    /** Show whether sound is muted on the mute button. */
    showMuted(muted: boolean): void {
        this.muteButton.textContent = muted ? '🔇' : '🔊';
        this.muteButton.title = muted ? 'Sound off (M)' : 'Sound on (M)';
    }

    showSpeed(speed: number, paused: boolean): void {
        this.speedLabel.textContent = paused ? 'Paused' : `${formatSpeed(speed)}×`;
        this.pauseButton.textContent = paused ? '▶' : '⏸';
        this.pauseButton.title = paused ? 'Resume (P)' : 'Pause (P)';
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

/** 0.25 → "¼", 0.5 → "½", others as numbers. */
function formatSpeed(speed: number): string {
    if (speed === 0.25) return '¼';
    if (speed === 0.5) return '½';
    return String(speed);
}
