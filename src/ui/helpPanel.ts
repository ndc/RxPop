import { POWER_COSTS } from '../sim/powers';
import { MAX_MANA, STARTING_MANA } from '../sim/mana';
import { DROWN_LOSS_TICKS, WALKER_FADE_TICKS } from '../sim/walker';
import type { Action } from '../input/keybindings';

/** The label shown for an action's key, e.g. "E" or "Esc". */
export type KeyLabel = (action: Action) => string;

/** A KeyLabel for a key map: the first key bound to each action, or "—" if none. */
export function keyLabelFrom(keyMap: ReadonlyMap<string, Action>): KeyLabel {
    return (action) => {
        const code = [...keyMap].find(([, a]) => a === action)?.[0] ?? '';
        return code.replace(/^Digit|^Key/, '').replace('Escape', 'Esc').replace('Slash', '?') || '—';
    };
}

/** localStorage key set once the player has seen the help, so it only opens by itself the first time. */
export const HELP_SEEN_KEY = 'seenHelp';

/** Where the seen flag is kept: localStorage in the game, a fake in tests. */
export interface FlagStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

function defaultStorage(): FlagStorage | null {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null; // storage blocked
    }
}

/** Whether the help has been shown before. Blocked storage counts as not seen. */
export function hasSeenHelp(storage = defaultStorage()): boolean {
    try {
        return storage?.getItem(HELP_SEEN_KEY) === '1';
    } catch {
        return false;
    }
}

export function markHelpSeen(storage = defaultStorage()): void {
    try {
        storage?.setItem(HELP_SEEN_KEY, '1');
    } catch {
        // storage blocked or full: the help just opens again next time
    }
}

const kbd = (text: string): string => `<kbd>${text}</kbd>`;

/** The "How to play" text, with the player's current key bindings. */
export function helpHtml(key: KeyLabel): string {
    const k = (action: Action): string => kbd(key(action));
    const power = (action: Action, name: string, cost: number, what: string): string =>
        `<tr><td>${k(action)}</td><td>${name}</td><td>${cost}</td><td>${what}</td></tr>`;
    return `
        <h3>The goal</h3>
        <p>Two tribes share the island: yours and the rival's. The game ends when only one is left.</p>

        <h3>How your tribe grows</h3>
        <ul>
            <li>Your people walk the island as <b>walkers</b>. When one finds <b>flat land</b>, it settles and builds.</li>
            <li>A <b>bigger walker carries more people</b>. Without a home, a walker loses one person every
                ${WALKER_FADE_TICKS / 10} seconds and <b>pulses dark</b> just before; at one person, it is about to vanish.</li>
            <li>Walkers caught by <b>rising water</b> splash about, losing one person every ${DROWN_LOSS_TICKS / 10} seconds,
                so bigger walkers last longer. They wade out if land is next to them; otherwise <b>raise the land under them</b> to save the rest.</li>
            <li>The more flat land around a building, the bigger it grows, and bigger buildings hold more people.</li>
            <li><b>People living in buildings make mana</b> (walkers don't). You start with ${STARTING_MANA} and can hold ${MAX_MANA}.</li>
        </ul>
        <p>So: <b>flatten land where your people are</b>, let them build, and spend the mana they give you.</p>

        <h3>Shaping the land</h3>
        <p>With <b>Shape land</b> (${k('toolShape')}): <b>left-click</b> a corner to raise it, <b>right-click</b> to lower it.
            Each corner that moves costs 1 mana; hover to see the cost.</p>

        <h3>Powers</h3>
        <p>Pick a power, then left-click where to cast it. Each pick casts once; right-click puts it away.</p>
        <table class="help-table">
            <tr><th>Key</th><th>Power</th><th>Mana</th><th></th></tr>
            ${power('toolBeacon', 'Beacon', POWER_COSTS.beacon, 'Your walkers gather around it. Cast it on your flag to take it down (free).')}
            ${power('toolEarthquake', 'Earthquake', POWER_COSTS.earthquake, 'Breaks up flat land; buildings there shrink or collapse.')}
            ${power('toolSwamp', 'Swamp', POWER_COSTS.swamp, 'Open land nearby turns to swamp: walkers sink, nothing is built.')}
            ${power('toolFlood', 'Flood', POWER_COSTS.flood, 'Lowers the whole island one step. Low land goes under.')}
        </table>

        <h3>Camera</h3>
        <p><b>Drag</b> to move the camera: left-drag rotates, right-drag pans, the wheel zooms.
            Keys: ${k('panForward')}${k('panLeft')}${k('panBack')}${k('panRight')} pan,
            ${k('rotateLeft')} ${k('rotateRight')} rotate, ${k('zoomIn')} ${k('zoomOut')} zoom, ${k('resetView')} reset.
            Click the minimap to jump there.</p>

        <h3>Game</h3>
        <p>${k('pause')} pause, ${k('slower')} ${k('faster')} slower / faster, ${k('mute')} sound, 💾 save.</p>

        <h3>Tips</h3>
        <ul>
            <li>Early on, flatten the ground right around your first buildings.</li>
            <li>Small huts send out walkers more often, so they spread your tribe fast; big buildings send out
                more people overall and make more mana.</li>
            <li>Let mana build up for a Beacon or an Earthquake when you need one.</li>
            <li>Watch the rival's population in the top-left. If it pulls ahead, break up their land.</li>
        </ul>

        <p class="help-note">Want a script to play for you? Open the ⟨/⟩ Script panel in a game; see SCRIPTING.md.</p>`;
}

/**
 * The "How to play" panel: a card over a dimmed background. ✕, a click on the
 * background or Esc closes it.
 */
export class HelpPanel {
    private readonly root: HTMLElement;

    /**
     * @param options.signal removes the Esc listener when aborted (for a panel that goes away with a game)
     * @param options.onClose called whenever the panel closes
     */
    constructor(
        key: KeyLabel,
        parent: HTMLElement = document.body,
        private readonly options: { signal?: AbortSignal; onClose?: () => void } = {},
    ) {
        this.root = document.createElement('div');
        this.root.className = 'help-dialog';
        this.root.hidden = true;
        this.root.innerHTML = `
            <div class="help-card" role="dialog" aria-label="How to play">
                <div class="help-head"><strong>How to play</strong>
                    <button type="button" data-id="close" class="help-close" title="Close">✕</button></div>
                <div class="help-body">${helpHtml(key)}</div>
            </div>`;
        parent.appendChild(this.root);
        this.root.querySelector('[data-id="close"]')!.addEventListener('click', () => this.close());
        this.root.addEventListener('click', (e) => { if (e.target === this.root) this.close(); });
        window.addEventListener('keydown', (e) => {
            if (this.isOpen && e.code === 'Escape') this.close();
        }, { signal: options.signal });
    }

    get isOpen(): boolean {
        return !this.root.hidden;
    }

    open(): void {
        markHelpSeen();
        this.root.hidden = false;
        (this.root.querySelector('[data-id="close"]') as HTMLButtonElement).focus();
    }

    close(): void {
        if (!this.isOpen) return;
        this.root.hidden = true;
        this.options.onClose?.();
    }

    toggle(): void {
        if (this.isOpen) this.close();
        else this.open();
    }
}
