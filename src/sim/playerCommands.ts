import type { World } from './world';
import type { TribeId } from './tribe';
import { POWER_COSTS, type PowerKind } from './powers';

/**
 * Something a human god asked for with a click or key: shape a corner, cast a
 * power, take their beacon down, or send their own script a command. Clicks don't change the world
 * directly; they are queued (World.queueCommand) and applied at the start of
 * the next tick, in the order queued. So a game is its seed plus, for each
 * tick, the commands applied in it, and an online game can send just those.
 */
export type PlayerCommand =
    | { kind: 'raise' | 'lower'; x: number; y: number }
    | { kind: 'cast'; power: PowerKind; tx: number; ty: number }
    | { kind: 'removeBeacon' }
    | { kind: 'command'; name: string; tx: number; ty: number };

/** A command and the tribe whose god gave it. */
export interface TribeCommand {
    tribe: TribeId;
    command: PlayerCommand;
}

/** A command as it was applied at the start of a tick, and how it went. */
export interface AppliedCommand extends TribeCommand {
    ok: boolean;
    /** Mana charged (0 when refused). */
    cost: number;
    /** Why it was refused, when known. */
    reason?: 'mana' | 'target';
}

/** Apply one command for `tribe`, with the same checks and costs as always. */
export function applyCommand(world: World, tribe: TribeId, command: PlayerCommand): AppliedCommand {
    switch (command.kind) {
        case 'raise':
        case 'lower': {
            const result = world.terraform(command.x, command.y, command.kind, tribe);
            const reason = result.ok ? undefined : world.heightmap.inBounds(command.x, command.y) ? 'mana' : 'target';
            return { tribe, command, ok: result.ok, cost: result.ok ? result.cost : 0, ...(reason && { reason }) };
        }
        case 'cast': {
            const result = world.castPower(tribe, command.power, command.tx, command.ty);
            return { tribe, command, ...result };
        }
        case 'removeBeacon':
            return { tribe, command, ...world.removeBeacon(tribe) };
        case 'command': {
            const ok = world.issueCommand(tribe, command.name, command.tx, command.ty);
            return { tribe, command, ok, cost: 0, ...(!ok && { reason: 'target' as const }) };
        }
    }
}

/**
 * A command read from untrusted data (a message from the network), or null if
 * it isn't one. Only the known fields are kept; whether the target is valid is
 * left to applyCommand, which refuses bad targets the same way for everyone.
 */
export function parseCommand(value: unknown): PlayerCommand | null {
    if (typeof value !== 'object' || value === null) return null;
    const o = value as Record<string, unknown>;
    switch (o.kind) {
        case 'raise':
        case 'lower':
            if (!Number.isInteger(o.x) || !Number.isInteger(o.y)) return null;
            return { kind: o.kind, x: o.x as number, y: o.y as number };
        case 'cast':
            if (typeof o.power !== 'string' || !Object.hasOwn(POWER_COSTS, o.power)) return null;
            if (!Number.isInteger(o.tx) || !Number.isInteger(o.ty)) return null;
            return { kind: 'cast', power: o.power as PowerKind, tx: o.tx as number, ty: o.ty as number };
        case 'removeBeacon':
            return { kind: 'removeBeacon' };
        case 'command':
            if (typeof o.name !== 'string' || !Number.isInteger(o.tx) || !Number.isInteger(o.ty)) return null;
            return { kind: 'command', name: o.name, tx: o.tx as number, ty: o.ty as number };
        default:
            return null;
    }
}
