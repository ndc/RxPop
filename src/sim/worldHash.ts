import type { World } from './world';
import type { WorldSnapshot } from './snapshot';

/**
 * A 32-bit fingerprint of everything in a world, taken between ticks. Two
 * worlds with the same hash are, for all practical purposes, the same world.
 * An online game compares hashes now and then to notice a player whose copy
 * of the game has drifted from the server's, and sends them a fresh snapshot.
 *
 * It hashes the snapshot's JSON (FNV-1a over its UTF-16 code units). Numbers
 * print the same way in every JavaScript engine, so engines agree on it.
 * At 192×192 a snapshot takes a few milliseconds: hash every so often, not every tick.
 */
export function worldHash(world: World): number {
    return snapshotHash(world.snapshot());
}

/** The hash of a world snapshot; equal to `worldHash` of the world it came from. */
export function snapshotHash(snapshot: WorldSnapshot): number {
    const text = JSON.stringify(snapshot);
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}
