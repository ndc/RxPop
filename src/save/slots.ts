import type { WorldSnapshot } from '../sim/snapshot';
import { MAP_KIND_LABELS, type MapKind, isMapKind } from '../sim/mapKinds';

/** Bump when the save format changes in a way old saves can't be read. */
export const SAVE_VERSION = 1;
export const SLOT_COUNT = 3;
const KEY_PREFIX = 'save:';

/** What a game was started with; needed to rebuild it on load. */
export interface SaveOptions {
    mapSize: number;
    /** Missing in saves from before map shapes existed. */
    mapKind?: MapKind;
    seed: number;
    rivalPersona: string;
}

/** One saved game. */
export interface SaveFile {
    version: number;
    /** When it was saved (ISO date). */
    savedAt: string;
    options: SaveOptions;
    world: WorldSnapshot;
}

/** A short summary of a slot, for the menu. */
export interface SlotSummary {
    slot: number;
    savedAt: string;
    tick: number;
    options: SaveOptions;
}

/** Where saves are kept; localStorage in the game, anything with the same shape in tests. */
export interface SaveStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

function defaultStorage(): SaveStorage | null {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null; // storage blocked (private mode, sandboxed frame)
    }
}

/**
 * Save slots 1..SLOT_COUNT in the browser. Every call is safe: a missing,
 * unreadable or outdated slot reads as empty, and a failed write (storage full
 * or blocked) returns false instead of throwing.
 */
export class SaveSlots {
    constructor(private readonly storage: SaveStorage | null = defaultStorage()) {}

    save(slot: number, options: SaveOptions, world: WorldSnapshot, savedAt = new Date()): boolean {
        if (!this.storage || !validSlot(slot)) return false;
        const file: SaveFile = { version: SAVE_VERSION, savedAt: savedAt.toISOString(), options, world };
        try {
            this.storage.setItem(KEY_PREFIX + slot, JSON.stringify(file));
            return true;
        } catch {
            return false;
        }
    }

    load(slot: number): SaveFile | null {
        if (!this.storage || !validSlot(slot)) return null;
        try {
            const text = this.storage.getItem(KEY_PREFIX + slot);
            if (!text) return null;
            const file = JSON.parse(text) as SaveFile;
            if (file?.version !== SAVE_VERSION || !file.world || !file.options) return null;
            return file;
        } catch {
            return null;
        }
    }

    /** A summary of every slot, null where empty. */
    list(): Array<SlotSummary | null> {
        const out: Array<SlotSummary | null> = [];
        for (let slot = 1; slot <= SLOT_COUNT; slot++) {
            const file = this.load(slot);
            out.push(file ? { slot, savedAt: file.savedAt, tick: file.world.tick, options: file.options } : null);
        }
        return out;
    }

    remove(slot: number): void {
        if (!this.storage || !validSlot(slot)) return;
        try {
            this.storage.removeItem(KEY_PREFIX + slot);
        } catch {
            // nothing to do
        }
    }
}

function validSlot(slot: number): boolean {
    return Number.isInteger(slot) && slot >= 1 && slot <= SLOT_COUNT;
}

/** "3:05 played · Archipelago 48×48 · seed 1234" style text for a slot. */
export function describeSlot(s: SlotSummary): string {
    const seconds = Math.floor(s.tick / 10);
    const played = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    const kind = isMapKind(s.options.mapKind) ? `${MAP_KIND_LABELS[s.options.mapKind]} ` : '';
    return `${played} played · ${kind}${s.options.mapSize}×${s.options.mapSize} · seed ${s.options.seed}`;
}
