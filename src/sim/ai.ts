import type { World } from './world';
import type { Building } from './building';
import type { Walker } from './walker';
import { BuildingLevel, flatHeight } from './flatness';
import { type TerraformAction, applyTerraform } from './mana';

/**
 * Helpers for gods that level land: they find safe one-step edits but decide
 * nothing. Deciding (which edit, when, how much to spend) is up to the god's
 * script; see src/scripts/builder.js. Scripts reach these through GodApi.
 */

/** A one-step edit of corner (x, y) and what it would cost. */
export interface Edit {
    x: number;
    y: number;
    action: TerraformAction;
    cost: number;
}

/** A levelling edit for a building, with how many levels it could still grow (1..3). */
export interface LevellingEdit extends Edit {
    room: number;
}

/**
 * Edits that level the 5×5 tiles around a building towards its ground height,
 * so it can grow. None for a castle (it can't grow) or a building not on flat land.
 */
export function levellingEdits(world: World, b: Building, maxCost: number): LevellingEdit[] {
    const h = flatHeight(world.heightmap, b.tx, b.ty);
    if (h === null || b.level === BuildingLevel.Castle) return [];
    const room = BuildingLevel.Castle - b.level;
    const edits: LevellingEdit[] = [];
    for (let y = b.ty - 2; y <= b.ty + 3; y++) {
        for (let x = b.tx - 2; x <= b.tx + 3; x++) {
            const edit = safeStepTowards(world, x, y, h, maxCost, b.id);
            if (edit) edits.push({ ...edit, room });
        }
    }
    return edits;
}

/** Edits that would help make a walker's tile flat land, so it can settle there. */
export function settlingEdits(world: World, w: Walker, maxCost: number): Edit[] {
    const map = world.heightmap;
    const tx = w.tileX;
    const ty = w.tileY;
    if (world.claimAt(tx, ty) !== 0) return [];
    const corners = [map.get(tx, ty), map.get(tx + 1, ty), map.get(tx, ty + 1), map.get(tx + 1, ty + 1)];
    const h = Math.max(1, Math.round(corners.reduce((a, b) => a + b) / 4));
    const edits: Edit[] = [];
    for (const [x, y] of [[tx, ty], [tx + 1, ty], [tx, ty + 1], [tx + 1, ty + 1]]) {
        const edit = safeStepTowards(world, x, y, h, maxCost, 0);
        if (edit) edits.push(edit);
    }
    return edits;
}

/**
 * An edit moving corner (x, y) one step towards height `h`, or null if it is
 * already there, off the map, costs more than `maxCost`, or would move any
 * corner of a tile claimed by another building (so it never damages
 * buildings, its own or anyone's). `self` is the building being helped,
 * whose claim is fair game.
 */
function safeStepTowards(world: World, x: number, y: number, h: number, maxCost: number, self: number): Edit | null {
    const map = world.heightmap;
    if (!map.inBounds(x, y)) return null;
    const current = map.get(x, y);
    if (current === h) return null;
    if (touchesOtherClaim(world, x, y, self)) return null; // cheap early reject

    const action: TerraformAction = current < h ? 'raise' : 'lower';
    const after = map.clone();
    const cost = applyTerraform(after, x, y, action);
    if (cost === 0 || cost > maxCost) return null;

    // The slope rule can push the edit outwards; check every corner it moved.
    // A corner moves at most one step per edit, and the push spreads at most
    // one corner per height step, so only a window of maxHeight around (x, y) can change.
    const r = map.maxHeight;
    for (let cy = Math.max(0, y - r); cy <= Math.min(map.size, y + r); cy++) {
        for (let cx = Math.max(0, x - r); cx <= Math.min(map.size, x + r); cx++) {
            if (after.get(cx, cy) !== map.get(cx, cy) && touchesOtherClaim(world, cx, cy, self)) return null;
        }
    }
    return { x, y, action, cost };
}

/** Whether any of the four tiles around corner (x, y) is claimed by a building other than `self`. */
function touchesOtherClaim(world: World, x: number, y: number, self: number): boolean {
    for (const [tx, ty] of [[x - 1, y - 1], [x, y - 1], [x - 1, y], [x, y]]) {
        const owner = world.claimAt(tx, ty);
        if (owner !== 0 && owner !== self) return true;
    }
    return false;
}
