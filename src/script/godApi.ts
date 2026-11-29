import type { GameEvent, World } from '../sim/world';
import type { TribeId } from '../sim/tribe';
import type { PowerKind } from '../sim/powers';
import type { RaidResult } from '../sim/combat';
import { RAID_AFTER_TICKS } from '../sim/combat';
import { BuildingLevel, buildingLevel } from '../sim/flatness';
import { GodEmitter } from './emitter';
import { type Edit, type LevellingEdit, levellingEdits, settlingEdits } from '../sim/ai';

/** Actions (raise, lower, cast) a god may take per tick. Extra calls are refused. */
export const ACTIONS_PER_TICK = 3;
/** A walker is announced as homeless once it has gone this many ticks without a home. */
export const HOMELESS_NOTICE_TICKS = RAID_AFTER_TICKS;

/** Snapshots handed to scripts. They are copies: changing them changes nothing in the game. */
export interface BuildingInfo {
    id: number;
    tribe: TribeId;
    tx: number;
    ty: number;
    level: BuildingLevel;
    population: number;
    capacity: number;
}

export interface WalkerInfo {
    id: number;
    tribe: TribeId;
    x: number;
    y: number;
    tileX: number;
    tileY: number;
    strength: number;
    homelessTicks: number;
    seeking: { tx: number; ty: number } | null;
}

export interface ActionResult {
    ok: boolean;
    /** Mana charged (0 when refused). */
    cost: number;
    reason?: 'mana' | 'target' | 'budget';
}

/** Everything a god can listen for, and what each handler receives. */
export interface GodEvents {
    /** After everything else this tick: a good moment to decide and act. */
    tick: { tick: number };
    fight: { x: number; y: number };
    raid: { tx: number; ty: number; result: RaidResult; attacker: TribeId; defender: TribeId };
    terraform: { x: number; y: number; action: 'raise' | 'lower'; tribe: TribeId };
    power: { power: PowerKind; tx: number; ty: number; tribe: TribeId };
    /** One of your buildings was raided (any result). */
    buildingAttacked: { tx: number; ty: number; result: RaidResult; attacker: TribeId };
    /** One of your buildings was captured or razed. */
    buildingLost: { tx: number; ty: number; result: 'captured' | 'razed'; attacker: TribeId };
    /** One of your walkers has gone HOMELESS_NOTICE_TICKS without finding a home. */
    walkerHomeless: WalkerInfo;
}

/**
 * The god of one tribe, as a script sees it: events to listen to, read-only
 * views of what the player could see on screen, and actions charged in mana
 * exactly like the player's clicks.
 *
 * Scripts run inside the simulation tick (see World.step), so everything is
 * deterministic: count time in ticks (10 per second), never in milliseconds.
 */
export class GodApi {
    private readonly emitter: GodEmitter<GodEvents>;
    private actionsLeft = ACTIONS_PER_TICK;
    private errorHandler: ((error: unknown, event: keyof GodEvents) => void) | null = null;
    /** Lines written with `log`; the script panel shows them. */
    readonly logs: string[] = [];

    constructor(
        private readonly world: World,
        readonly tribe: TribeId,
    ) {
        // A failing handler never breaks the game: the error goes to the error
        // handler (the script host), or to the log if there is none.
        this.emitter = new GodEmitter<GodEvents>((error, event) => {
            if (this.errorHandler) this.errorHandler(error, event);
            else this.log(`error in ${String(event)} handler: ${describeError(error)}`);
        });
    }

    /** Where handler errors go (set by the script host). */
    onError(handler: ((error: unknown, event: keyof GodEvents) => void) | null): void {
        this.errorHandler = handler;
    }

    // --- Events -------------------------------------------------------------

    on<K extends keyof GodEvents>(event: K, handler: (payload: GodEvents[K]) => void): () => void {
        return this.emitter.on(event, handler);
    }

    off<K extends keyof GodEvents>(event: K, handler: (payload: GodEvents[K]) => void): void {
        this.emitter.off(event, handler);
    }

    once<K extends keyof GodEvents>(event: K, handler: (payload: GodEvents[K]) => void): () => void {
        return this.emitter.once(event, handler);
    }

    /** Stop every handler of this god (used when a script is stopped). */
    removeAllListeners(): void {
        this.emitter.clear();
    }

    // --- Views (copies) -------------------------------------------------------

    get mana(): number {
        return this.world.tribes[this.tribe].mana;
    }

    get tick(): number {
        return this.world.tick;
    }

    /** Tiles along each side of the map (corners go 0..mapSize). */
    get mapSize(): number {
        return this.world.heightmap.size;
    }

    myBuildings(): BuildingInfo[] {
        return this.world.buildings.filter((b) => b.tribe === this.tribe).map(buildingInfo);
    }

    enemyBuildings(): BuildingInfo[] {
        return this.world.buildings.filter((b) => b.tribe !== this.tribe).map(buildingInfo);
    }

    myWalkers(): WalkerInfo[] {
        return this.world.walkers.filter((w) => w.tribe === this.tribe).map(walkerInfo);
    }

    /** Height of corner (x, y), or -1 off the map. */
    heightAt(x: number, y: number): number {
        return this.world.heightmap.inBounds(x, y) ? this.world.heightmap.get(x, y) : -1;
    }

    /** Whether tile (tx, ty) is swamp (walkers that enter it die; nothing can be built). */
    isSwamp(tx: number, ty: number): boolean {
        return this.world.isSwamp(tx, ty);
    }

    /** The biggest building the land allows on tile (tx, ty) (ignoring neighbours). */
    buildingLevelAt(tx: number, ty: number): BuildingLevel {
        return buildingLevel(this.world.heightmap, tx, ty);
    }

    // --- Actions (cost mana, limited per tick) -------------------------------

    raise(x: number, y: number): ActionResult {
        return this.act(() => this.world.terraform(x, y, 'raise', this.tribe));
    }

    lower(x: number, y: number): ActionResult {
        return this.act(() => this.world.terraform(x, y, 'lower', this.tribe));
    }

    cast(power: PowerKind, tx: number, ty: number): ActionResult {
        return this.act(() => this.world.castPower(this.tribe, power, tx, ty));
    }

    /** Move corner (x, y) one step towards height `h` (raise or lower as needed). */
    levelTowards(x: number, y: number, h: number): ActionResult {
        const current = this.heightAt(x, y);
        if (current < 0) return { ok: false, cost: 0, reason: 'target' };
        if (current === h) return { ok: true, cost: 0 };
        return current < h ? this.raise(x, y) : this.lower(x, y);
    }

    /**
     * Safe one-step edits that level the land around one of your buildings so it
     * can grow, each with its mana `cost` and the levels of `room` left to grow.
     * Edits that would touch another building's land are never offered.
     */
    levellingCandidates(building: BuildingInfo, maxCost = Infinity): LevellingEdit[] {
        const b = this.world.buildings.find((x) => x.id === building.id && x.tribe === this.tribe);
        return b ? levellingEdits(this.world, b, maxCost) : [];
    }

    /** Safe one-step edits that would help flatten the tile under one of your walkers. */
    settlingCandidates(walker: WalkerInfo, maxCost = Infinity): Edit[] {
        const w = this.world.walkers.find((x) => x.id === walker.id && x.tribe === this.tribe);
        return w ? settlingEdits(this.world, w, maxCost) : [];
    }

    /**
     * A random number in [0, 1) from the game's seeded generator. Use this,
     * not Math.random, so games replay exactly.
     */
    random(): number {
        return this.world.random();
    }

    /** Write a line to this god's log (shown in the script panel). */
    log(...parts: unknown[]): void {
        this.logs.push(`[${this.world.tick}] ${parts.map(String).join(' ')}`);
        if (this.logs.length > 200) this.logs.splice(0, this.logs.length - 200);
    }

    // --- Called by World ------------------------------------------------------

    /**
     * Deliver one tick's events, then the shortcuts, then `tick`. World calls
     * this once per tick, at the end of the tick. The action budget refills first.
     */
    dispatch(events: readonly GameEvent[]): void {
        this.actionsLeft = ACTIONS_PER_TICK;
        const snapshot = [...events]; // the god's own actions add events; don't chase them

        for (const e of snapshot) {
            switch (e.kind) {
                case 'fight': this.emitter.emit('fight', { x: e.x, y: e.y }); break;
                case 'raid': this.emitter.emit('raid', { ...e }); break;
                case 'terraform': this.emitter.emit('terraform', { x: e.x, y: e.y, action: e.action, tribe: e.tribe }); break;
                case 'power': this.emitter.emit('power', { power: e.power, tx: e.tx, ty: e.ty, tribe: e.tribe }); break;
            }
        }

        for (const e of snapshot) {
            if (e.kind !== 'raid' || e.defender !== this.tribe) continue;
            const where = { tx: e.tx, ty: e.ty, attacker: e.attacker };
            this.emitter.emit('buildingAttacked', { ...where, result: e.result });
            if (e.result !== 'repelled') this.emitter.emit('buildingLost', { ...where, result: e.result });
        }

        if (this.emitter.listenerCount('walkerHomeless') > 0) {
            for (const w of this.world.walkers) {
                if (w.tribe === this.tribe && w.homelessTicks === HOMELESS_NOTICE_TICKS) {
                    this.emitter.emit('walkerHomeless', walkerInfo(w));
                }
            }
        }

        this.emitter.emit('tick', { tick: this.world.tick });
    }

    private act(run: () => ActionResult): ActionResult {
        if (this.actionsLeft <= 0) return { ok: false, cost: 0, reason: 'budget' };
        this.actionsLeft--;
        const result = run();
        if (result.ok || result.reason) return result;
        // terraform() gives no reason: it reports the would-be cost when unaffordable,
        // and 0 for a corner off the map.
        return { ok: false, cost: 0, reason: result.cost > 0 ? 'mana' : 'target' };
    }
}

/** A short one-line description of something thrown. */
export function describeError(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function buildingInfo(b: World['buildings'][number]): BuildingInfo {
    return {
        id: b.id, tribe: b.tribe, tx: b.tx, ty: b.ty,
        level: b.level, population: b.population, capacity: b.capacity,
    };
}

function walkerInfo(w: World['walkers'][number]): WalkerInfo {
    const seeking = w.seeking;
    return {
        id: w.id, tribe: w.tribe, x: w.x, y: w.y, tileX: w.tileX, tileY: w.tileY,
        strength: w.strength, homelessTicks: w.homelessTicks,
        seeking: seeking ? { tx: seeking.tx, ty: seeking.ty } : null,
    };
}
