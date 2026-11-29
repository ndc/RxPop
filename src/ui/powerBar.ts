import { POWER_COSTS, type PowerKind } from '../sim/powers';
import type { Action } from '../input/keybindings';

/** What a left click on the map does: shape the land, or cast a power. */
export type Tool = 'shape' | PowerKind;

interface ToolInfo {
    label: string;
    icon: string;
    /** Key binding action that selects this tool. */
    action: Action;
}

/** Every tool the bar can show, in bar order. Powers appear once they exist in POWER_COSTS. */
const TOOLS: Record<string, ToolInfo> = {
    shape: { label: 'Shape land', icon: '⛰', action: 'toolShape' },
    beacon: { label: 'Beacon', icon: '⚑', action: 'toolBeacon' },
    earthquake: { label: 'Earthquake', icon: '≋', action: 'toolEarthquake' },
    swamp: { label: 'Swamp', icon: '❖', action: 'toolSwamp' },
    flood: { label: 'Flood', icon: '≈', action: 'toolFlood' },
};

/** The tools available right now: shaping plus every implemented power. */
export function availableTools(): Tool[] {
    return Object.keys(TOOLS).filter((t) => t === 'shape' || t in POWER_COSTS) as Tool[];
}

/** The tool a key binding action selects, if any. */
export function toolForAction(action: Action): Tool | null {
    return availableTools().find((t) => TOOLS[t].action === action) ?? null;
}

export function toolLabel(tool: Tool): string {
    return TOOLS[tool].label;
}

/**
 * A row of buttons at the bottom of the screen, one per tool, each with its
 * key and cost. Powers the player can't afford are dimmed. The selected tool
 * is highlighted.
 */
export class PowerBar {
    private readonly root: HTMLElement;
    private readonly buttons = new Map<Tool, HTMLButtonElement>();
    private current: Tool = 'shape';

    constructor(
        private readonly onSelect: (tool: Tool) => void,
        keyLabel: (action: Action) => string,
        parent: HTMLElement = document.body,
    ) {
        this.root = document.createElement('div');
        this.root.className = 'power-bar';
        for (const tool of availableTools()) {
            const info = TOOLS[tool];
            const cost = tool === 'shape' ? 'per corner' : `${POWER_COSTS[tool]} mana`;
            const button = document.createElement('button');
            button.type = 'button';
            button.title = `${info.label} (${keyLabel(info.action)})`;
            button.innerHTML =
                `<span class="pb-icon">${info.icon}</span>` +
                `<span class="pb-label">${info.label}</span>` +
                `<span class="pb-meta">${keyLabel(info.action)} · ${cost}</span>`;
            button.addEventListener('click', () => this.onSelect(tool));
            this.root.appendChild(button);
            this.buttons.set(tool, button);
        }
        parent.appendChild(this.root);
        this.select('shape');
    }

    get selected(): Tool {
        return this.current;
    }

    /** Highlight `tool` as the selected one. */
    select(tool: Tool): void {
        this.current = tool;
        for (const [t, button] of this.buttons) button.classList.toggle('selected', t === tool);
    }

    /** Dim the powers that cost more than `mana`. */
    updateAffordable(mana: number): void {
        for (const [tool, button] of this.buttons) {
            if (tool === 'shape') continue;
            button.classList.toggle('unaffordable', POWER_COSTS[tool] > mana);
        }
    }
}
