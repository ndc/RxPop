/**
 * The names of the map shapes, apart from the generators (src/sim/mapgen.ts)
 * so the start menu and save slots can list them without loading the game.
 */

export const MAP_KINDS = ['continent', 'archipelago', 'twin', 'lagoon'] as const;
export type MapKind = typeof MAP_KINDS[number];

export const MAP_KIND_LABELS: Readonly<Record<MapKind, string>> = {
    continent: 'Continent',
    archipelago: 'Archipelago',
    twin: 'Twin isles',
    lagoon: 'Lagoon',
};

export function isMapKind(value: unknown): value is MapKind {
    return typeof value === 'string' && (MAP_KINDS as readonly string[]).includes(value);
}
