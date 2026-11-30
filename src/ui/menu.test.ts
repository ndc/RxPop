import { describe, expect, it } from 'vitest';
import { CUSTOM_RIVAL, RIVAL_SCRIPT_STORAGE_KEY, loadRivalScript, rivalController, saveRivalScript } from './menu';
import { Heightmap } from '../sim/heightmap';
import { World } from '../sim/world';
import { RIVAL } from '../sim/tribe';

function memoryStorage(): { getItem(k: string): string | null; setItem(k: string, v: string): void; items: Map<string, string> } {
    const items = new Map<string, string>();
    return { items, getItem: (k) => items.get(k) ?? null, setItem: (k, v) => { items.set(k, v); } };
}

describe('rivalController', () => {
    it('plays a persona when no script was written', () => {
        expect(rivalController({ rivalPersona: 'builder' })).toEqual({ kind: 'ai', persona: 'builder' });
    });

    it('plays the player\'s script for a custom rival, even an empty one', () => {
        const source = 'god.on("tick", () => {});';
        expect(rivalController({ rivalPersona: CUSTOM_RIVAL, rivalScript: source })).toEqual({ kind: 'script', source });
        expect(rivalController({ rivalPersona: CUSTOM_RIVAL, rivalScript: '' })).toEqual({ kind: 'script', source: '' });
    });

    it('keeps a custom rival\'s script in a saved world', () => {
        const source = 'god.log("hi");';
        const world = new World(new Heightmap(8), 1, [{ kind: 'human' }, rivalController({ rivalPersona: CUSTOM_RIVAL, rivalScript: source })]);
        const restored = World.fromSnapshot(JSON.parse(JSON.stringify(world.snapshot())));
        expect(restored.tribes[RIVAL].controller).toEqual({ kind: 'script', source });
    });
});

describe('rival script storage', () => {
    it('remembers the last custom rival script', () => {
        const storage = memoryStorage();
        expect(loadRivalScript(storage)).toBeNull();
        saveRivalScript('god.log(1);', storage);
        expect(storage.items.get(RIVAL_SCRIPT_STORAGE_KEY)).toBe('god.log(1);');
        expect(loadRivalScript(storage)).toBe('god.log(1);');
    });

    it('never throws when storage is blocked or missing', () => {
        const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
        expect(loadRivalScript(blocked)).toBeNull();
        expect(() => saveRivalScript('x', blocked)).not.toThrow();
        expect(loadRivalScript(null)).toBeNull();
    });
});
