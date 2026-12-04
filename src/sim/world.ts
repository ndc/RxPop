import { Heightmap, SeededRandom } from './heightmap';
import type { WorldSnapshot } from './snapshot';
import { DROWN_LOSS_TICKS, ORDER_COST, WALKER_FADE_TICKS, Walker, isLandTile } from './walker';
import { Building, claimRadius } from './building';
import { BuildingLevel, buildingLevel } from './flatness';
import {
    MANA_PER_PERSON_PER_TICK, MAX_MANA,
    type TerraformAction, type TerraformResult, applyTerraform, terraformCost,
} from './mana';
import { type Controller, DEFAULT_POLICY, PLAYER, type TribeId, TribeState, applyPolicy } from './tribe';
import { type CastResult, POWER_COSTS, type PowerKind, SWAMP_RADIUS, earthquake, pullToBeacons } from './powers';
import { GodApi } from '../script/godApi';
import { type AppliedCommand, type PlayerCommand, type TribeCommand, applyCommand } from './playerCommands';
import {
    RAID_RETARGET_TICKS, type RaidResult, chooseRaidTargets, raid, resolveWalkerFights,
} from './combat';

/** Ticks a newly released walker must wander before it may settle (10 ticks = 1 s). */
export const NEW_WALKER_SETTLE_DELAY = 30;
/** Free tiles a new building needs between its claim and any other building's. */
export const SETTLE_SPACING = 1;
export { WALKER_FADE_TICKS } from './walker';

/**
 * Something worth showing that happened during the last tick. Positions are in
 * tile coordinates (terraform: corner coordinates). The renderer turns these
 * into short visual effects and alerts. Edits and casts made between ticks
 * (by the player) are recorded too and cleared at the start of the next tick.
 */
export type GameEvent =
    | { kind: 'fight'; x: number; y: number }
    /** A walker in the sea lost one of its people (see DROWN_LOSS_TICKS). */
    | { kind: 'drown'; x: number; y: number; tribe: TribeId }
    | { kind: 'raid'; tx: number; ty: number; result: RaidResult; attacker: TribeId; defender: TribeId }
    | { kind: 'terraform'; x: number; y: number; action: TerraformAction; tribe: TribeId }
    | { kind: 'power'; power: PowerKind; tx: number; ty: number; tribe: TribeId }
    | { kind: 'command'; name: string; tx: number; ty: number; tribe: TribeId };

/** Longest command name kept (see World.issueCommand). */
export const MAX_COMMAND_NAME = 32;

export type Outcome =
    | { over: false }
    | { over: true; winner: TribeId | null };

/**
 * All simulation state in one place. Advanced only by `step()`, one fixed tick
 * at a time, and uses its own seeded random numbers so a game can be replayed
 * exactly from the same seed and inputs.
 */
export class World {
    readonly heightmap: Heightmap;
    readonly walkers: Walker[] = [];
    readonly buildings: Building[] = [];
    /** Number of ticks run so far. */
    tick = 0;
    /** One entry per tribe, indexed by TribeId. In a single-player game tribe 0 (PLAYER) is the human. */
    readonly tribes: TribeState[];
    /** What happened during the last `step()`; cleared at the start of each step. */
    readonly events: GameEvent[] = [];
    /** Script-facing gods, created on first request with `god(tribe)`. */
    private readonly gods = new Map<TribeId, GodApi>();
    /** Events gods have not heard yet; see step(). */
    private readonly godBacklog: GameEvent[] = [];
    /** How many of `events` the gods have already been given. */
    private dispatchedUpTo = 0;
    /** Seeded random source for everything in the simulation. Never use Math.random in sim code. */
    readonly random: () => number;
    private readonly rng: SeededRandom;
    private nextWalkerId = 1;
    private nextBuildingId = 1;
    /** Id of the building claiming each tile, 0 for none. Indexed ty * size + tx. */
    private readonly claims: Int32Array;
    /** Swamp tiles (index ty * size + tx), each with the corner heights it had when it became swamp. */
    private readonly swamps = new Map<number, number[]>();
    private swampChanges = 0;
    /** Commands waiting for the next tick (see queueCommand). */
    private readonly pendingCommands: TribeCommand[] = [];
    /** The commands applied at the start of the last `step()`, in order, with how each went. */
    readonly appliedCommands: AppliedCommand[] = [];

    constructor(heightmap: Heightmap, seed: number, controllers: Controller[] = [{ kind: 'human' }]) {
        this.heightmap = heightmap;
        this.tribes = controllers.map((c, id) => new TribeState(id, c));
        this.rng = new SeededRandom(seed);
        this.random = () => this.rng.next();
        this.claims = new Int32Array(heightmap.size * heightmap.size);
    }

    /** Everything in the world as plain data, safe to save as JSON. Take it between ticks. */
    snapshot(): WorldSnapshot {
        const map = this.heightmap;
        const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
        return {
            size: map.size,
            maxHeight: map.maxHeight,
            heights: map.toArray(),
            tick: this.tick,
            random: this.rng.state,
            nextWalkerId: this.nextWalkerId,
            nextBuildingId: this.nextBuildingId,
            tribes: this.tribes.map((t) => ({
                controller: copy(t.controller), mana: t.mana, beacon: t.beacon ? { ...t.beacon } : null, policy: { ...t.policy },
            })),
            walkers: this.walkers.map((w) => w.toSnapshot()),
            buildings: this.buildings.map((b) => b.toSnapshot()),
            swamps: [...this.swamps].map(([i, corners]) => [i, [...corners]]),
            pendingGodEvents: copy([...this.godBacklog, ...this.events.slice(this.dispatchedUpTo)]),
        };
    }

    /** A world that carries on exactly where `snapshot()` was taken (scripts must be started again). */
    static fromSnapshot(s: WorldSnapshot): World {
        const world = new World(
            Heightmap.fromArray(s.size, s.maxHeight, s.heights), 0, s.tribes.map((t) => t.controller),
        );
        world.restore(s);
        return world;
    }

    /**
     * Make this world exactly the one `snapshot()` was taken from, in place, so
     * views drawing it carry on (an online game resyncing with its server). The
     * snapshot must have this world's map size and number of tribes; tribe
     * controllers stay as they are. Queued commands and this tick's events are dropped.
     */
    restore(s: WorldSnapshot): void {
        const map = this.heightmap;
        if (s.size !== map.size || s.maxHeight !== map.maxHeight || s.tribes.length !== this.tribes.length) {
            throw new RangeError('the snapshot is of a different world');
        }
        map.load(s.heights);
        this.tick = s.tick;
        this.rng.state = s.random;
        this.nextWalkerId = s.nextWalkerId;
        this.nextBuildingId = s.nextBuildingId;
        s.tribes.forEach((t, i) => {
            const tribe = this.tribes[i];
            tribe.mana = t.mana;
            tribe.beacon = t.beacon ? { ...t.beacon } : null;
            tribe.policy = t.policy ? applyPolicy(DEFAULT_POLICY, t.policy).policy : { ...DEFAULT_POLICY };
        });
        this.walkers.length = 0;
        for (const w of s.walkers) this.walkers.push(Walker.fromSnapshot(w));
        this.buildings.length = 0;
        this.claims.fill(0);
        for (const b of s.buildings) {
            const building = Building.fromSnapshot(b);
            this.buildings.push(building);
            this.setClaim(building, building.id);
        }
        this.swamps.clear();
        for (const [i, corners] of s.swamps) this.swamps.set(i, [...corners]);
        this.swampChanges++;
        this.events.length = 0;
        this.dispatchedUpTo = 0;
        this.godBacklog.length = 0;
        this.godBacklog.push(...s.pendingGodEvents);
        this.pendingCommands.length = 0;
        this.appliedCommands.length = 0;
    }

    /**
     * Place up to `count` walkers on random land tiles. Returns how many were
     * placed; fewer if there is little or no land.
     */
    spawnWalkers(count: number, tribe: TribeId = PLAYER): number {
        const size = this.heightmap.size;
        let placed = 0;
        for (let attempt = 0; placed < count && attempt < count * 100; attempt++) {
            const tx = Math.floor(this.random() * size);
            const ty = Math.floor(this.random() * size);
            if (!isLandTile(this.heightmap, tx, ty)) continue;
            this.walkers.push(new Walker(this.nextWalkerId++, tx, ty, 1, tribe));
            placed++;
        }
        return placed;
    }

    /**
     * Place up to `count` walkers of `tribe` on land tiles near (tx, ty): random
     * tiles within `radius`, widening the search if the land there is too small.
     * Returns how many were placed.
     */
    spawnWalkersNear(count: number, tribe: TribeId, tx: number, ty: number, radius = 3): number {
        let placed = 0;
        for (let r = radius; placed < count && r <= this.heightmap.size; r *= 2) {
            for (let attempt = 0; placed < count && attempt < count * 50; attempt++) {
                const x = tx + Math.floor(this.random() * (2 * r + 1)) - r;
                const y = ty + Math.floor(this.random() * (2 * r + 1)) - r;
                if (!isLandTile(this.heightmap, x, y)) continue;
                this.walkers.push(new Walker(this.nextWalkerId++, x, y, 1, tribe));
                placed++;
            }
        }
        return placed;
    }

    /** Whether tile (tx, ty) is swamp: deadly to walkers, and nothing can be built there. */
    isSwamp(tx: number, ty: number): boolean {
        const size = this.heightmap.size;
        if (tx < 0 || ty < 0 || tx >= size || ty >= size) return false;
        return this.swamps.has(ty * size + tx);
    }

    /** A number that changes whenever swamp appears or clears, so views can tell when to redraw. */
    get swampVersion(): number {
        return this.swampChanges;
    }

    /** Id of the building claiming tile (tx, ty), or 0 if unclaimed or off the map. */
    claimAt(tx: number, ty: number): number {
        const size = this.heightmap.size;
        if (tx < 0 || ty < 0 || tx >= size || ty >= size) return 0;
        return this.claims[ty * size + tx];
    }

    /**
     * Advance the simulation by one tick: the simulation itself, then the gods
     * of this world hear about it and may act. A game whose scripts run in
     * sandboxes calls the two phases itself, so it can wait for the scripts.
     */
    step(): void {
        this.dispatchGods(this.stepSimulation());
    }

    /**
     * The first phase of `step()`: everything but the gods. Returns the events
     * the gods should hear this tick (pass them to `dispatchGods`, or to each
     * sandboxed script in tribe order).
     */
    stepSimulation(): readonly GameEvent[] {
        this.tick++;
        // Events added after the gods were last told (by gods acting during their
        // dispatch, or by the player between ticks) are kept so every god hears them.
        this.godBacklog.push(...this.events.slice(this.dispatchedUpTo));
        this.events.length = 0;
        this.dispatchedUpTo = 0;
        // The gods' clicks since the last tick come first, so this tick's events include them.
        this.appliedCommands.length = 0;
        for (const { tribe, command } of this.pendingCommands) this.appliedCommands.push(applyCommand(this, tribe, command));
        this.pendingCommands.length = 0;
        if (this.tick % RAID_RETARGET_TICKS === 0) {
            chooseRaidTargets(this.walkers, this.buildings, (tribe) => this.tribes[tribe].policy);
            pullToBeacons(this.walkers, this.tribes);
        }
        for (const walker of this.walkers) walker.step(this.heightmap, this.random);
        this.clearReshapedSwamps();
        this.removeLostWalkers();
        this.fightWalkers();
        this.raidBuildings();
        this.settleWalkers();
        this.updateBuildings();
        for (const tribe of this.tribes) {
            const income = this.settledPopulationOf(tribe.id) * MANA_PER_PERSON_PER_TICK;
            tribe.mana = Math.min(MAX_MANA, tribe.mana + income);
        }
        // Last: scripted gods hear about this tick and may act (deterministically, in tribe order).
        // Everything since the last dispatch: late events from last tick (gods acting,
        // the player clicking between ticks) followed by this tick's.
        const forGods = [...this.godBacklog, ...this.events];
        this.godBacklog.length = 0;
        this.dispatchedUpTo = this.events.length;
        return forGods;
    }

    /** The second phase of `step()`: every god of this world hears `forGods`, in tribe order. */
    dispatchGods(forGods: readonly GameEvent[]): void {
        for (const god of [...this.gods.values()].sort((a, b) => a.tribe - b.tribe)) god.dispatch(forGods);
    }

    /**
     * Queue a command from `tribe`'s human god, applied at the start of the next
     * tick (see PlayerCommand). Its result is in `appliedCommands` after that
     * tick. Queued commands are not part of a snapshot.
     */
    queueCommand(tribe: TribeId, command: PlayerCommand): void {
        if (!this.tribes[tribe]) throw new RangeError(`no tribe ${tribe}`);
        this.pendingCommands.push({ tribe, command });
    }

    /** Tribe 0's mana (shortcut for `tribes[PLAYER].mana`, for tests and single player). */
    get mana(): number { return this.tribes[PLAYER].mana; }
    set mana(value: number) { this.tribes[PLAYER].mana = value; }

    /** Everyone in all tribes: people in buildings plus people out walking. */
    get population(): number {
        let total = this.settledPopulation;
        for (const w of this.walkers) total += w.strength;
        return total;
    }

    /** People in all tribes living in buildings. */
    get settledPopulation(): number {
        let total = 0;
        for (const b of this.buildings) total += b.population;
        return total;
    }

    /**
     * The scripting interface for `tribe`'s god (created on first use). Its
     * handlers run at the end of every tick, after all of that tick's events.
     */
    god(tribe: TribeId): GodApi {
        if (!this.tribes[tribe]) throw new RangeError(`no tribe ${tribe}`);
        let god = this.gods.get(tribe);
        if (!god) {
            god = new GodApi(this, tribe);
            this.gods.set(tribe, god);
        }
        return god;
    }

    /**
     * Cast a divine power for `tribe` at tile (tx, ty), paying its fixed mana
     * cost. Refused, with nothing charged, if the tribe can't afford it or the
     * target isn't valid for that power.
     */
    castPower(tribe: TribeId, power: PowerKind, tx: number, ty: number): CastResult {
        const state = this.tribes[tribe];
        if (!state) throw new RangeError(`no tribe ${tribe}`);
        const cost = POWER_COSTS[power];
        if (cost > state.mana) return { ok: false, cost: 0, reason: 'mana' };

        switch (power) {
            case 'beacon':
                if (!isLandTile(this.heightmap, tx, ty)) return { ok: false, cost: 0, reason: 'target' };
                state.beacon = { tx, ty };
                break;
            case 'swamp':
                if (this.makeSwamp(tx, ty) === 0) return { ok: false, cost: 0, reason: 'target' };
                break;
            case 'flood':
                // Affects the whole island; (tx, ty) is only where the god pointed.
                if (tx < 0 || ty < 0 || tx >= this.heightmap.size || ty >= this.heightmap.size) {
                    return { ok: false, cost: 0, reason: 'target' };
                }
                this.heightmap.lowerAll();
                break;
            case 'earthquake':
                if (tx < 0 || ty < 0 || tx >= this.heightmap.size || ty >= this.heightmap.size) {
                    return { ok: false, cost: 0, reason: 'target' };
                }
                earthquake(this.heightmap, tx, ty, this.random);
                break;
        }
        state.mana -= cost;
        this.events.push({ kind: 'power', power, tx, ty, tribe });
        return { ok: true, cost };
    }

    /**
     * Order one of `tribe`'s walkers to head for tile (tx, ty), paying
     * ORDER_COST (see Walker.order). Refused, with nothing charged, if the
     * walker isn't the tribe's, the tile isn't land, or the tribe can't afford it.
     */
    orderWalker(tribe: TribeId, walkerId: number, tx: number, ty: number): CastResult {
        const state = this.tribes[tribe];
        if (!state) throw new RangeError(`no tribe ${tribe}`);
        const walker = this.walkers.find((w) => w.id === walkerId && w.tribe === tribe);
        if (!walker || !Number.isInteger(tx) || !Number.isInteger(ty) || !isLandTile(this.heightmap, tx, ty)) {
            return { ok: false, cost: 0, reason: 'target' };
        }
        if (ORDER_COST > state.mana) return { ok: false, cost: 0, reason: 'mana' };
        walker.order(tx, ty);
        state.mana -= ORDER_COST;
        return { ok: true, cost: ORDER_COST };
    }

    /**
     * A player's command for their own god's script, about tile (tx, ty):
     * only that tribe's god hears it, as a `command` event at the next tick.
     * Being an event, it is part of the game's record, so games still replay.
     * Returns false (and records nothing) for a tile off the map.
     */
    issueCommand(tribe: TribeId, name: string, tx: number, ty: number): boolean {
        if (!this.tribes[tribe]) throw new RangeError(`no tribe ${tribe}`);
        const size = this.heightmap.size;
        if (!Number.isInteger(tx) || !Number.isInteger(ty) || tx < 0 || ty < 0 || tx >= size || ty >= size) return false;
        this.events.push({ kind: 'command', name: String(name).slice(0, MAX_COMMAND_NAME), tx, ty, tribe });
        return true;
    }

    /**
     * Change how `tribe`'s people behave (see TribePolicy). Settings are
     * clamped to POLICY_LIMITS; unknown ones are ignored. Free of charge.
     * Refused if `changes` holds no setting at all.
     */
    setPolicy(tribe: TribeId, changes: unknown): CastResult {
        const state = this.tribes[tribe];
        if (!state) throw new RangeError(`no tribe ${tribe}`);
        const { policy, changed } = applyPolicy(state.policy, changes);
        if (!changed) return { ok: false, cost: 0, reason: 'target' };
        state.policy = policy;
        return { ok: true, cost: 0 };
    }

    /** Free one of `tribe`'s walkers from its order, back to wandering. Free of charge. */
    dismissWalker(tribe: TribeId, walkerId: number): CastResult {
        if (!this.tribes[tribe]) throw new RangeError(`no tribe ${tribe}`);
        const walker = this.walkers.find((w) => w.id === walkerId && w.tribe === tribe);
        if (!walker || !walker.isOrdered) return { ok: false, cost: 0, reason: 'target' };
        walker.stopSeeking();
        return { ok: true, cost: 0 };
    }

    /**
     * Take down `tribe`'s beacon. Free of charge. Its walkers heading for the
     * beacon go back to wandering; ordered walkers and raiders carry on.
     * Refused if the tribe has no beacon.
     */
    removeBeacon(tribe: TribeId): CastResult {
        const state = this.tribes[tribe];
        if (!state) throw new RangeError(`no tribe ${tribe}`);
        const beacon = state.beacon;
        if (!beacon) return { ok: false, cost: 0, reason: 'target' };
        for (const w of this.walkers) {
            const goal = w.seeking;
            if (w.tribe === tribe && !w.isOrdered && goal && goal.tx === beacon.tx && goal.ty === beacon.ty) w.stopSeeking();
        }
        state.beacon = null;
        return { ok: true, cost: 0 };
    }

    /**
     * Whether the game is still on. A tribe is out once it has no people left
     * (no walkers, no buildings); the game is over when at most one tribe
     * remains. `winner` is null if the last tribes died together. A world with
     * a single tribe has no opponent, so it is always still playing.
     */
    outcome(): Outcome {
        if (this.tribes.length < 2) return { over: false };
        const alive = this.tribes.filter((t) => this.populationOf(t.id) > 0);
        if (alive.length > 1) return { over: false };
        return { over: true, winner: alive.length === 1 ? alive[0].id : null };
    }

    /** Everyone in one tribe: people in its buildings plus its people out walking. */
    populationOf(tribe: TribeId): number {
        let total = this.settledPopulationOf(tribe);
        for (const w of this.walkers) if (w.tribe === tribe) total += w.strength;
        return total;
    }

    /** People of one tribe living in buildings. Only they generate that tribe's mana. */
    settledPopulationOf(tribe: TribeId): number {
        let total = 0;
        for (const b of this.buildings) if (b.tribe === tribe) total += b.population;
        return total;
    }

    /**
     * Raise or lower a corner, paying its cost from the acting tribe's mana. The
     * edit happens only if it can be paid for in full; an edit that changes
     * nothing costs nothing.
     */
    terraform(x: number, y: number, action: TerraformAction, tribe: TribeId = PLAYER): TerraformResult {
        const state = this.tribes[tribe];
        if (!state) throw new RangeError(`no tribe ${tribe}`);
        if (!this.heightmap.inBounds(x, y)) return { ok: false, cost: 0 };
        const cost = terraformCost(this.heightmap, x, y, action);
        if (cost > state.mana) return { ok: false, cost };
        applyTerraform(this.heightmap, x, y, action);
        if (cost > 0) this.events.push({ kind: 'terraform', x, y, action, tribe });
        state.mana -= cost;
        return { ok: true, cost };
    }

    /**
     * Each building first adapts to the land under it (it may be destroyed,
     * shrink or grow), then gains people, and sends half of them out as a
     * walker once it is full.
     */
    private updateBuildings(): void {
        let kept = 0;
        for (const building of this.buildings) {
            if (!this.adaptToLand(building)) continue; // destroyed
            building.grow();
            if (building.isFull) this.releaseWalker(building, building.release(this.tribes[building.tribe].policy.releaseShare));
            this.buildings[kept++] = building;
        }
        this.buildings.length = kept;
    }

    /**
     * Match the building's level to what the land now allows. Returns false if
     * the building was destroyed because its tile is no longer flat land.
     */
    private adaptToLand(building: Building): boolean {
        const allowed = buildingLevel(this.heightmap, building.tx, building.ty);
        if (allowed === building.level) return true;

        if (allowed === BuildingLevel.None) {
            // Everyone walks out (and starts drowning if the tile is now water).
            this.setClaim(building, 0);
            this.releaseWalker(building, building.population);
            return false;
        }

        if (allowed < building.level) {
            // Shrink: a smaller claim is always free. People who no longer fit walk out.
            this.resize(building, allowed);
            const excess = building.population - building.capacity;
            if (excess > 0) {
                building.population -= excess;
                this.releaseWalker(building, excess);
            }
            return true;
        }

        // Grow, as far as the neighbours' claims allow.
        const level = this.fittingLevel(building.tx, building.ty, allowed, building.id);
        if (level > building.level) this.resize(building, level);
        return true;
    }

    private resize(building: Building, level: BuildingLevel): void {
        this.setClaim(building, 0);
        building.level = level;
        this.setClaim(building, building.id);
    }

    /**
     * `people` leave the building as one walker starting on its tile. If that
     * tile is water they start drowning (see DROWN_LOSS_TICKS), and may wade
     * out or be saved.
     */
    private releaseWalker(building: Building, people: number): void {
        if (people <= 0) return;
        const walker = new Walker(this.nextWalkerId++, building.tx, building.ty, people, building.tribe);
        walker.settleDelay = NEW_WALKER_SETTLE_DELAY;
        this.walkers.push(walker);
    }

    /** Enemy walkers that meet fight; the dead are removed. */
    private fightWalkers(): void {
        const survivors = resolveWalkerFights(this.walkers, this.heightmap.size, (a, b) => {
            this.events.push({ kind: 'fight', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        });
        if (survivors.length === this.walkers.length) return;
        this.walkers.length = 0;
        this.walkers.push(...survivors);
    }

    /**
     * A walker standing on a tile claimed by an enemy building attacks that
     * building (see `raid`). The walker is used up either way; a building left
     * with nobody inside is removed.
     */
    private raidBuildings(): void {
        let attacked = false;
        for (const walker of this.walkers) {
            const id = this.claimAt(walker.tileX, walker.tileY);
            if (id === 0) continue;
            const building = this.buildings.find((b) => b.id === id);
            if (!building || building.tribe === walker.tribe) continue;
            attacked = true;
            const attacker = walker.tribe;
            const defender = building.tribe;
            const result = raid(walker, building);
            this.events.push({ kind: 'raid', tx: building.tx, ty: building.ty, result, attacker, defender });
            if (result === 'razed') {
                this.setClaim(building, 0);
                this.buildings.splice(this.buildings.indexOf(building), 1);
            }
        }
        if (!attacked) return;
        let kept = 0;
        for (const walker of this.walkers) if (walker.strength > 0) this.walkers[kept++] = walker;
        this.walkers.length = kept;
    }

    /**
     * Turn the unclaimed land tiles within SWAMP_RADIUS of (tx, ty) into swamp.
     * Tiles with buildings on them (claimed) are spared. Returns tiles turned.
     */
    private makeSwamp(tx: number, ty: number): number {
        let made = 0;
        for (let y = ty - SWAMP_RADIUS; y <= ty + SWAMP_RADIUS; y++) {
            for (let x = tx - SWAMP_RADIUS; x <= tx + SWAMP_RADIUS; x++) {
                if (!isLandTile(this.heightmap, x, y) || this.claimAt(x, y) !== 0 || this.isSwamp(x, y)) continue;
                this.swamps.set(y * this.heightmap.size + x, this.tileCorners(x, y));
                made++;
            }
        }
        if (made > 0) this.swampChanges++;
        return made;
    }

    /** Reshaping a swamp tile (any of its corners moving) drains it. */
    private clearReshapedSwamps(): void {
        const size = this.heightmap.size;
        for (const [i, corners] of this.swamps) {
            const tx = i % size;
            const ty = (i - tx) / size;
            const now = this.tileCorners(tx, ty);
            if (now.some((h, k) => h !== corners[k])) {
                this.swamps.delete(i);
                this.swampChanges++;
            }
        }
    }

    private tileCorners(tx: number, ty: number): number[] {
        const m = this.heightmap;
        return [m.get(tx, ty), m.get(tx + 1, ty), m.get(tx, ty + 1), m.get(tx + 1, ty + 1)];
    }

    /** Remove walkers that drowned or faded away (see DROWN_LOSS_TICKS and WALKER_FADE_TICKS). */
    private removeLostWalkers(): void {
        let kept = 0;
        for (const walker of this.walkers) {
            if (!isLandTile(this.heightmap, walker.tileX, walker.tileY)) {
                // In the sea it loses people fast, but its god may raise the
                // land under it in time to save the rest.
                walker.drowningTicks++;
                if (walker.drowningTicks % DROWN_LOSS_TICKS === 0) {
                    walker.strength--;
                    this.events.push({ kind: 'drown', x: walker.x, y: walker.y, tribe: walker.tribe });
                }
                if (walker.strength > 0) this.walkers[kept++] = walker;
                continue;
            }
            walker.drowningTicks = 0;
            if (this.isSwamp(walker.tileX, walker.tileY)) continue; // sank into a swamp
            // Life on the road is hard: a walker loses one person every
            // WALKER_FADE_TICKS without a home, and is gone when none are left.
            // This keeps the population in step with the land that can hold it.
            walker.homelessTicks++;
            if (walker.homelessTicks % WALKER_FADE_TICKS === 0) walker.strength--;
            if (walker.strength > 0) this.walkers[kept++] = walker;
        }
        this.walkers.length = kept;
    }

    /**
     * A walker standing at the centre of a tile where a building fits settles
     * there: it is removed and a building holding its people takes its place.
     * A walker under its god's order walks on until it arrives.
     */
    private settleWalkers(): void {
        let kept = 0;
        for (const walker of this.walkers) {
            if (walker.isDrowning) { // no settling in the sea
                this.walkers[kept++] = walker;
                continue;
            }
            if (walker.settleDelay > 0) {
                walker.settleDelay--;
                this.walkers[kept++] = walker;
                continue;
            }
            if (walker.isOrdered) { // under orders: settles only once it arrives
                this.walkers[kept++] = walker;
                continue;
            }
            const atCentre = walker.x === walker.tileX + 0.5 && walker.y === walker.tileY + 0.5;
            if (atCentre && this.trySettle(walker.tileX, walker.tileY, walker.strength, walker.tribe)) continue;
            this.walkers[kept++] = walker;
        }
        this.walkers.length = kept;
    }

    /**
     * Build on (tx, ty) if possible. A new building also needs a gap of
     * SETTLE_SPACING free tiles around its claim, so settlements don't pack
     * together and every building keeps room to grow. Returns whether a building was placed.
     */
    private trySettle(tx: number, ty: number, people: number, tribe: TribeId): boolean {
        if (this.isSwamp(tx, ty)) return false; // nothing can be built in a swamp
        const level = this.fittingLevel(tx, ty, buildingLevel(this.heightmap, tx, ty), 0, SETTLE_SPACING);
        if (level === BuildingLevel.None) return false;

        const building = new Building(this.nextBuildingId++, tx, ty, level, people, tribe);
        this.buildings.push(building);
        this.setClaim(building, building.id);
        return true;
    }

    /**
     * The largest level up to `wanted` whose claim around (tx, ty), widened by
     * `spacing` tiles, doesn't overlap any other building's claim. `self` is the
     * building being resized, whose own claim doesn't count. None if nothing fits.
     */
    private fittingLevel(tx: number, ty: number, wanted: BuildingLevel, self = 0, spacing = 0): BuildingLevel {
        for (let level = wanted; level > BuildingLevel.None; level--) {
            if (this.isClaimFree(tx, ty, claimRadius(level) + spacing, self)) return level;
        }
        return BuildingLevel.None;
    }

    private isClaimFree(tx: number, ty: number, radius: number, self = 0): boolean {
        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const owner = this.claimAt(tx + dx, ty + dy);
                if (owner !== 0 && owner !== self) return false;
            }
        }
        return true;
    }

    /** Write `id` (or 0 to release) over the building's claim area. */
    private setClaim(building: Building, id: number): void {
        const size = this.heightmap.size;
        const radius = claimRadius(building.level);
        for (let y = building.ty - radius; y <= building.ty + radius; y++) {
            for (let x = building.tx - radius; x <= building.tx + radius; x++) {
                if (x >= 0 && y >= 0 && x < size && y < size) this.claims[y * size + x] = id;
            }
        }
    }
}
