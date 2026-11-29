import type { Heightmap } from './heightmap';

/** Mana at the start of a game. */
export const STARTING_MANA = 50;
/** Mana can't be stored beyond this. */
export const MAX_MANA = 500;
/** Mana gained each tick per person living in a building (walkers don't count). */
export const MANA_PER_PERSON_PER_TICK = 0.005;

export type TerraformAction = 'raise' | 'lower';

export interface TerraformResult {
    /** False when the corner is off the map or the edit costs more mana than there is. */
    ok: boolean;
    /** Corners the edit changes: its mana cost. 0 when it would change nothing. */
    cost: number;
}

/** What an edit would cost, worked out on a copy so the map itself is untouched. */
export function terraformCost(map: Heightmap, x: number, y: number, action: TerraformAction): number {
    if (!map.inBounds(x, y)) return 0;
    return applyTerraform(map.clone(), x, y, action);
}

/** Apply an edit to the map. Returns the number of corners changed. */
export function applyTerraform(map: Heightmap, x: number, y: number, action: TerraformAction): number {
    return action === 'raise' ? map.raise(x, y) : map.lower(x, y);
}
