import { describe, expect, it } from 'vitest';
import { generateIsland } from '../sim/heightmap';
import { World } from '../sim/world';
import { SAVE_VERSION, SLOT_COUNT, SaveSlots, type SaveStorage, describeSlot } from './slots';

/** An in-memory stand-in for localStorage. */
function memoryStorage(): SaveStorage & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
        data,
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => { data.set(k, v); },
        removeItem: (k) => { data.delete(k); },
    };
}

const options = { mapSize: 32, seed: 5, rivalPersona: 'builder' };

function someWorld(): World {
    const world = new World(generateIsland(32, 5), 5, [{ kind: 'human' }, { kind: 'human' }]);
    world.spawnWalkers(5);
    for (let i = 0; i < 50; i++) world.step();
    return world;
}

describe('SaveSlots', () => {
    it('saves and loads a game', () => {
        const slots = new SaveSlots(memoryStorage());
        const world = someWorld();
        expect(slots.save(2, options, world.snapshot(), new Date('2026-01-02T03:04:05Z'))).toBe(true);
        const file = slots.load(2)!;
        expect(file.version).toBe(SAVE_VERSION);
        expect(file.options).toEqual(options);
        expect(file.savedAt).toBe('2026-01-02T03:04:05.000Z');
        expect(World.fromSnapshot(file.world).snapshot()).toEqual(world.snapshot());
    });

    it('lists every slot, with null for empty ones', () => {
        const slots = new SaveSlots(memoryStorage());
        slots.save(1, options, someWorld().snapshot());
        const list = slots.list();
        expect(list).toHaveLength(SLOT_COUNT);
        expect(list[0]).toMatchObject({ slot: 1, tick: 50, options });
        expect(list.slice(1)).toEqual([null, null]);
    });

    it('treats damaged or outdated saves as empty', () => {
        const storage = memoryStorage();
        const slots = new SaveSlots(storage);
        storage.setItem('save:1', '{not json');
        storage.setItem('save:2', JSON.stringify({ version: SAVE_VERSION + 1, options, world: {} }));
        expect(slots.load(1)).toBeNull();
        expect(slots.load(2)).toBeNull();
    });

    it('fails softly when storage is unavailable or full', () => {
        expect(new SaveSlots(null).save(1, options, someWorld().snapshot())).toBe(false);
        const full: SaveStorage = { ...memoryStorage(), setItem: () => { throw new Error('QuotaExceeded'); } };
        expect(new SaveSlots(full).save(1, options, someWorld().snapshot())).toBe(false);
    });

    it('rejects slots outside 1..SLOT_COUNT', () => {
        const slots = new SaveSlots(memoryStorage());
        expect(slots.save(0, options, someWorld().snapshot())).toBe(false);
        expect(slots.load(SLOT_COUNT + 1)).toBeNull();
    });

    it('describes a slot for the menu', () => {
        expect(describeSlot({ slot: 1, savedAt: '', tick: 1850, options })).toBe('3:05 played · 32×32 · seed 5');
        const archipelago = { ...options, mapKind: 'archipelago' as const };
        expect(describeSlot({ slot: 1, savedAt: '', tick: 1850, options: archipelago })).toBe('3:05 played · Archipelago 32×32 · seed 5');
    });
});
