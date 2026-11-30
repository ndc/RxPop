import { describe, expect, it } from 'vitest';
import * as rx from 'rxjs';
import {
    CUSTOM_RIVAL, RIVAL_SCRIPT_STORAGE_KEY, loadPanelScript, loadRivalScript, personaOptions, playerController, rivalController,
    saveRivalScript,
} from './menu';

describe('personaOptions', () => {
    const personas = [
        { name: 'easy', label: 'Easy', difficulty: 1, blurb: 'gentle' },
        { name: 'hard', label: 'Hard', difficulty: 3, blurb: 'fierce' },
    ];

    it('lists the rivals in order, labelled with their difficulty, with one selected', () => {
        const html = personaOptions(personas, { 1: 'easy', 3: 'hard' }, 'hard');
        expect(html).toBe(
            '<option value="easy" title="gentle">Easy (easy)</option>'
            + '<option value="hard" title="fierce" selected>Hard (hard)</option>',
        );
    });

    it('leaves the label alone for an unnamed difficulty', () => {
        expect(personaOptions(personas.slice(0, 1), {}, 'none')).toBe('<option value="easy" title="gentle">Easy</option>');
    });
});
import { SCRIPT_STORAGE_KEY } from './scriptPanel';
import { Heightmap } from '../sim/heightmap';
import { World } from '../sim/world';
import { PLAYER, RIVAL } from '../sim/tribe';
import { startScripts } from '../script/host';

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

describe('playerController', () => {
    it('lets you play, or your script play your tribe from the first tick', () => {
        expect(playerController({})).toEqual({ kind: 'human' });
        expect(playerController({ playerScript: 'god.log(1);' })).toEqual({ kind: 'script', source: 'god.log(1);' });
    });

    it('starts a scripted player and rival together (script vs script)', async () => {
        const world = new World(new Heightmap(8), 1, [
            playerController({ playerScript: 'god.log("me");' }),
            rivalController({ rivalPersona: CUSTOM_RIVAL, rivalScript: 'god.log("them");' }),
        ]);
        const states = startScripts(world, rx).map((h) => h.state);
        expect(states).toEqual(['running', 'running']);
        expect(world.god(PLAYER).logs).toContain('[0] me');
        expect(world.god(RIVAL).logs).toContain('[0] them');
    });
});

describe('rival script storage', () => {
    it('reads your script panel\'s script for a scripted start', () => {
        const storage = memoryStorage();
        expect(loadPanelScript(storage)).toBeNull();
        storage.setItem(SCRIPT_STORAGE_KEY, 'god.log(2);');
        expect(loadPanelScript(storage)).toBe('god.log(2);');
    });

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
