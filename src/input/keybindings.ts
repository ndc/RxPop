/**
 * Key bindings: which physical keys (KeyboardEvent.code) trigger which action.
 * `code` names the key's position, not its letter, so ESDF stays under the
 * same fingers on AZERTY or Dvorak layouts.
 *
 * Customise without a UI by storing overrides in localStorage, e.g. in the
 * browser console:
 *
 *   localStorage.setItem('keybindings', JSON.stringify({ panForward: ['KeyW'], panLeft: ['KeyA'] }))
 *
 * then reload. Each listed action replaces its default keys; actions you leave
 * out keep their defaults. Remove the item to go back to the defaults.
 */

export const ACTIONS = [
    'panForward', 'panBack', 'panLeft', 'panRight',
    'rotateLeft', 'rotateRight',
    'zoomIn', 'zoomOut',
    'resetView',
    'toolShape', 'toolBeacon', 'toolEarthquake', 'toolSwamp', 'toolFlood',
    'pause', 'slower', 'faster', 'mute',
    'command',
    'help',
] as const;

export type Action = (typeof ACTIONS)[number];
export type Bindings = Record<Action, readonly string[]>;

export const DEFAULT_BINDINGS: Bindings = {
    panForward: ['KeyE', 'ArrowUp'],
    panBack: ['KeyD', 'ArrowDown'],
    panLeft: ['KeyS', 'ArrowLeft'],
    panRight: ['KeyF', 'ArrowRight'],
    rotateLeft: ['KeyW'],
    rotateRight: ['KeyR'],
    zoomIn: ['KeyQ', 'Equal', 'NumpadAdd'],
    zoomOut: ['KeyA', 'Minus', 'NumpadSubtract'],
    resetView: ['Home'],
    toolShape: ['Digit1', 'Escape'],
    toolBeacon: ['Digit2'],
    toolEarthquake: ['Digit3'],
    toolSwamp: ['Digit4'],
    toolFlood: ['Digit5'],
    pause: ['KeyP'],
    slower: ['BracketLeft'],
    faster: ['BracketRight'],
    mute: ['KeyM'],
    command: ['KeyC'],
    help: ['Slash', 'F1'],
};

export const STORAGE_KEY = 'keybindings';

/**
 * Merge user overrides into the defaults. Invalid JSON, unknown actions and
 * non-string keys are ignored, so a typo never breaks the controls.
 */
export function parseOverrides(json: string | null, defaults: Bindings = DEFAULT_BINDINGS): Bindings {
    const result: Bindings = { ...defaults };
    if (!json) return result;

    let raw: unknown;
    try {
        raw = JSON.parse(json);
    } catch {
        console.warn(`Ignoring invalid ${STORAGE_KEY} JSON in localStorage`);
        return result;
    }
    if (typeof raw !== 'object' || raw === null) return result;

    for (const [action, keys] of Object.entries(raw)) {
        if (!(ACTIONS as readonly string[]).includes(action)) {
            console.warn(`Ignoring unknown key binding action "${action}"`);
            continue;
        }
        const codes = Array.isArray(keys) ? keys : [keys];
        result[action as Action] = codes.filter((k): k is string => typeof k === 'string');
    }
    return result;
}

/**
 * Build a key code → action lookup. A key claimed by an overridden action is
 * taken away from any action still using its default, so overrides always win.
 */
export function buildKeyMap(bindings: Bindings, defaults: Bindings = DEFAULT_BINDINGS): Map<string, Action> {
    const map = new Map<string, Action>();
    const overridden = ACTIONS.filter((a) => bindings[a] !== defaults[a]);
    const unchanged = ACTIONS.filter((a) => bindings[a] === defaults[a]);
    for (const action of [...unchanged, ...overridden]) {
        for (const code of bindings[action]) map.set(code, action);
    }
    return map;
}

/** Defaults merged with anything saved in localStorage. */
export function loadKeyMap(): Map<string, Action> {
    let stored: string | null = null;
    try {
        stored = localStorage.getItem(STORAGE_KEY);
    } catch {
        // Storage can be blocked (private mode, sandboxed frame); defaults still work.
    }
    return buildKeyMap(parseOverrides(stored));
}

/** Whether a key event belongs to a text field (e.g. the script editor), so game keys should ignore it. */
export function isTyping(e: KeyboardEvent): boolean {
    const target = e.target as HTMLElement | null;
    if (!target || typeof target.tagName !== 'string') return false;
    return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
}
