import { describe, expect, it, vi } from 'vitest';
import { ACTIONS, DEFAULT_BINDINGS, buildKeyMap, parseOverrides } from './keybindings';

describe('default key bindings', () => {
    it('uses ESDF to pan, W/R to rotate and Q/A to zoom', () => {
        const map = buildKeyMap(DEFAULT_BINDINGS);
        expect(map.get('KeyE')).toBe('panForward');
        expect(map.get('KeyS')).toBe('panLeft');
        expect(map.get('KeyD')).toBe('panBack');
        expect(map.get('KeyF')).toBe('panRight');
        expect(map.get('KeyW')).toBe('rotateLeft');
        expect(map.get('KeyR')).toBe('rotateRight');
        expect(map.get('KeyQ')).toBe('zoomIn');
        expect(map.get('KeyA')).toBe('zoomOut');
    });

    it('never binds one key to two actions', () => {
        const seen = new Set<string>();
        for (const action of ACTIONS) {
            for (const code of DEFAULT_BINDINGS[action]) {
                expect(seen.has(code), code).toBe(false);
                seen.add(code);
            }
        }
    });
});

describe('parseOverrides', () => {
    it('returns the defaults when nothing is stored', () => {
        expect(parseOverrides(null)).toEqual(DEFAULT_BINDINGS);
    });

    it('replaces only the actions that are overridden', () => {
        const b = parseOverrides(JSON.stringify({ panForward: ['KeyI'] }));
        expect(b.panForward).toEqual(['KeyI']);
        expect(b.panBack).toBe(DEFAULT_BINDINGS.panBack);
    });

    it('accepts a single key as a plain string', () => {
        expect(parseOverrides(JSON.stringify({ zoomIn: 'KeyZ' })).zoomIn).toEqual(['KeyZ']);
    });

    it('ignores invalid JSON, unknown actions and non-string keys', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(parseOverrides('{not json')).toEqual(DEFAULT_BINDINGS);
        const b = parseOverrides(JSON.stringify({ fly: ['KeyX'], zoomOut: ['KeyZ', 42] }));
        expect(b).not.toHaveProperty('fly');
        expect(b.zoomOut).toEqual(['KeyZ']);
        warn.mockRestore();
    });
});

describe('buildKeyMap', () => {
    it('lets an override take a key away from a default action', () => {
        // Move "pan forward" to W, which rotateLeft uses by default.
        const map = buildKeyMap(parseOverrides(JSON.stringify({ panForward: ['KeyW'] })));
        expect(map.get('KeyW')).toBe('panForward');
        expect(map.has('KeyE')).toBe(false);
    });
});
