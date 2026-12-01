import { describe, expect, it } from 'vitest';
import { HELP_SEEN_KEY, hasSeenHelp, helpHtml, keyLabelFrom, markHelpSeen } from './helpPanel';
import { DEFAULT_BINDINGS, buildKeyMap, parseOverrides } from '../input/keybindings';
import { POWER_COSTS } from '../sim/powers';

const defaults = keyLabelFrom(buildKeyMap(DEFAULT_BINDINGS));

describe('keyLabelFrom', () => {
    it('labels keys the way the power bar does', () => {
        expect(defaults('toolShape')).toBe('1');
        expect(defaults('panForward')).toBe('E');
        expect(defaults('pause')).toBe('P');
    });

    it('shows the help key as "?"', () => {
        expect(defaults('help')).toBe('?');
    });

    it('shows a dash for an action with no key', () => {
        const none = keyLabelFrom(buildKeyMap(parseOverrides(JSON.stringify({ mute: [] }))));
        expect(none('mute')).toBe('—');
    });
});

describe('helpHtml', () => {
    it('lists every power with its key and cost', () => {
        const html = helpHtml(defaults);
        const rows: Array<[string, string, number]> = [
            ['2', 'Beacon', POWER_COSTS.beacon],
            ['3', 'Earthquake', POWER_COSTS.earthquake],
            ['4', 'Swamp', POWER_COSTS.swamp],
            ['5', 'Flood', POWER_COSTS.flood],
        ];
        for (const [key, name, cost] of rows) {
            expect(html).toContain(`<td><kbd>${key}</kbd></td><td>${name}</td><td>${cost}</td>`);
        }
    });

    it('shows rebound keys', () => {
        const rebound = keyLabelFrom(buildKeyMap(parseOverrides(JSON.stringify({ panForward: ['KeyW'] }))));
        expect(helpHtml(rebound)).toContain('<kbd>W</kbd><kbd>S</kbd>');
    });
});

describe('help seen flag', () => {
    const fakeStorage = () => {
        const items = new Map<string, string>();
        return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), items };
    };

    it('is unset at first, and set once marked', () => {
        const storage = fakeStorage();
        expect(hasSeenHelp(storage)).toBe(false);
        markHelpSeen(storage);
        expect(storage.items.get(HELP_SEEN_KEY)).toBe('1');
        expect(hasSeenHelp(storage)).toBe(true);
    });

    it('treats blocked storage as not seen, without throwing', () => {
        const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
        expect(hasSeenHelp(blocked)).toBe(false);
        expect(() => markHelpSeen(blocked)).not.toThrow();
        expect(hasSeenHelp(null)).toBe(false);
    });
});
