import { type MapKind, generateMap } from './mapgen';
import { World } from './world';
import { type Controller, PLAYER, RIVAL } from './tribe';
import { type TilePos, findStartPositions } from './startPositions';

/** Walkers each tribe starts with. */
export const STARTING_WALKERS = 10;

/**
 * A new two-tribe game: the island from the seed, and each tribe as a cluster
 * of walkers at opposite ends of it. `starts` holds where each tribe began
 * (indexed by tribe), for pointing the camera. Used by the game in the browser
 * and by the online server, so both build exactly the same world.
 */
export function newGameWorld(
    mapKind: MapKind, mapSize: number, seed: number, controllers: [Controller, Controller],
): { world: World; starts: [TilePos, TilePos] } {
    const world = new World(generateMap(mapKind, mapSize, seed), seed, controllers);
    const starts = findStartPositions(world.heightmap);
    if (!starts) throw new Error('the island is too small for two tribes');
    world.spawnWalkersNear(STARTING_WALKERS, PLAYER, starts[0].tx, starts[0].ty);
    world.spawnWalkersNear(STARTING_WALKERS, RIVAL, starts[1].tx, starts[1].ty);
    return { world, starts };
}
