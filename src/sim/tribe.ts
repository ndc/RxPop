import { STARTING_MANA } from './mana';

/** Index of a tribe in `World.tribes`. */
export type TribeId = number;

/** The human player's tribe. */
export const PLAYER: TribeId = 0;
/** The first computer-controlled rival. */
export const RIVAL: TribeId = 1;

/**
 * Who makes a tribe's decisions. An AI names the persona that sets its style of
 * play (personas are defined with the AI itself). A script tribe is played by
 * JavaScript `source` run by the script host (src/script/host.ts).
 */
export type Controller =
    | { kind: 'human' }
    | { kind: 'ai'; persona: string }
    | { kind: 'script'; source: string };

/** Per-tribe state that isn't stored on its walkers and buildings. */
export class TribeState {
    /** The tribe's god's power, spent on terraforming. Fractional; show it rounded down. */
    mana = STARTING_MANA;
    /** Tile the tribe's walkers gather at (see the Beacon power), or null. */
    beacon: { tx: number; ty: number } | null = null;

    constructor(
        readonly id: TribeId,
        readonly controller: Controller,
    ) {}
}
