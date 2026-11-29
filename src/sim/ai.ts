import type { World } from './world';
import type { Building } from './building';
import type { Walker } from './walker';
import type { TribeId } from './tribe';
import { BuildingLevel, flatHeight } from './flatness';
import { type TerraformAction, applyTerraform } from './mana';

/**
 * A persona is an AI god's style of play, as plain numbers: how often it acts,
 * how much it saves, and how it weighs its options. A new persona is a new
 * entry in PERSONAS, not new code.
 */
export interface Persona {
    /** Ticks between actions (10 ticks = 1 s). */
    thinkInterval: number;
    /** Mana it always keeps in hand; it only spends what is above this. */
    manaReserve: number;
    /** Never makes a single edit costing more than this. */
    maxCostPerAction: number;
    /** Weight for levelling land around its buildings so they can grow. */
    growWeight: number;
    /** Weight for levelling land under its walkers so they can settle. */
    settleWeight: number;
    /** How many of its buildings and walkers it considers each time it thinks. */
    lookAt: number;
}

export const PERSONAS: Record<string, Persona> = {
    /**
     * Patient: grows its settlements, keeps a little mana back. Paced like an
     * attentive human: about one small edit per second.
     */
    builder: {
        thinkInterval: 10,
        manaReserve: 10,
        maxCostPerAction: 8,
        growWeight: 1,
        settleWeight: 0.6,
        lookAt: 4,
    },
};

export function getPersona(name: string): Persona {
    const persona = PERSONAS[name];
    if (!persona) throw new RangeError(`unknown persona "${name}"`);
    return persona;
}

/** One possible edit and how much the AI likes it. */
interface Candidate {
    x: number;
    y: number;
    action: TerraformAction;
    score: number;
}

/**
 * Computer-controlled god for one tribe. Each time it thinks it looks at a few
 * of its buildings and walkers, lists corners that are out of level with them,
 * scores each edit by (benefit × persona weight) / mana cost, and makes the
 * best one it can afford.
 */
export class AiGod {
    constructor(
        readonly tribe: TribeId,
        readonly persona: Persona,
    ) {}

    /** Called every tick; acts only every `thinkInterval` ticks. */
    step(world: World): void {
        // Offset by tribe so several AIs don't all think on the same tick.
        if ((world.tick + this.tribe) % this.persona.thinkInterval !== 0) return;

        const budget = Math.min(
            world.tribes[this.tribe].mana - this.persona.manaReserve,
            this.persona.maxCostPerAction,
        );
        if (budget < 1) return;

        let best: Candidate | null = null;
        for (const b of this.sample(world.buildings.filter((b) => b.tribe === this.tribe), world)) {
            for (const c of this.growCandidates(world, b, budget)) if (!best || c.score > best.score) best = c;
        }
        for (const w of this.sample(world.walkers.filter((w) => w.tribe === this.tribe), world)) {
            for (const c of this.settleCandidates(world, w, budget)) if (!best || c.score > best.score) best = c;
        }

        if (best) world.terraform(best.x, best.y, best.action, this.tribe);
    }

    /** Up to `lookAt` items chosen at random (with the world's seeded random). */
    private sample<T>(items: T[], world: World): T[] {
        if (items.length <= this.persona.lookAt) return items;
        const picked: T[] = [];
        const pool = items.slice();
        for (let i = 0; i < this.persona.lookAt; i++) {
            const j = Math.floor(world.random() * pool.length);
            picked.push(pool[j]);
            pool[j] = pool[pool.length - 1];
            pool.pop();
        }
        return picked;
    }

    /**
     * Corners in the 5×5 tiles around a building that differ from its ground
     * height. Levelling them lets it grow; more room to grow scores higher.
     */
    private *growCandidates(world: World, b: Building, budget: number): Generator<Candidate> {
        const h = flatHeight(world.heightmap, b.tx, b.ty);
        if (h === null || b.level === BuildingLevel.Castle) return;
        const room = BuildingLevel.Castle - b.level;
        for (let y = b.ty - 2; y <= b.ty + 3; y++) {
            for (let x = b.tx - 2; x <= b.tx + 3; x++) {
                const c = this.levelTowards(world, x, y, h, budget, b.id, this.persona.growWeight * room);
                if (c) yield c;
            }
        }
    }

    /** Corners of a walker's tile that would need to move to make that tile flat land. */
    private *settleCandidates(world: World, w: Walker, budget: number): Generator<Candidate> {
        const map = world.heightmap;
        const tx = w.tileX;
        const ty = w.tileY;
        if (world.claimAt(tx, ty) !== 0) return;
        const corners = [map.get(tx, ty), map.get(tx + 1, ty), map.get(tx, ty + 1), map.get(tx + 1, ty + 1)];
        const h = Math.max(1, Math.round(corners.reduce((a, b) => a + b) / 4));
        for (const [x, y] of [[tx, ty], [tx + 1, ty], [tx, ty + 1], [tx + 1, ty + 1]]) {
            const c = this.levelTowards(world, x, y, h, budget, 0, this.persona.settleWeight);
            if (c) yield c;
        }
    }

    /**
     * An edit moving corner (x, y) one step towards height `h`, or null if it is
     * already there, off the map, too expensive, or would move any corner of a
     * tile claimed by another building (so the AI never damages buildings, its
     * own or anyone's). `self` is the building being helped, whose claim is fair game.
     */
    private levelTowards(
        world: World, x: number, y: number, h: number, budget: number, self: number, weight: number,
    ): Candidate | null {
        const map = world.heightmap;
        if (!map.inBounds(x, y)) return null;
        const current = map.get(x, y);
        if (current === h) return null;
        if (touchesOtherClaim(world, x, y, self)) return null; // cheap early reject

        const action: TerraformAction = current < h ? 'raise' : 'lower';
        const after = map.clone();
        const cost = applyTerraform(after, x, y, action);
        if (cost === 0 || cost > budget) return null;

        // The slope rule can push the edit outwards; check every corner it moved.
        // A corner moves at most one step per edit, and the push spreads at most
        // one corner per height step, so only a window of maxHeight around (x, y) can change.
        const r = map.maxHeight;
        for (let cy = Math.max(0, y - r); cy <= Math.min(map.size, y + r); cy++) {
            for (let cx = Math.max(0, x - r); cx <= Math.min(map.size, x + r); cx++) {
                if (after.get(cx, cy) !== map.get(cx, cy) && touchesOtherClaim(world, cx, cy, self)) return null;
            }
        }
        return { x, y, action, score: weight / cost };
    }
}

/** Whether any of the four tiles around corner (x, y) is claimed by a building other than `self`. */
function touchesOtherClaim(world: World, x: number, y: number, self: number): boolean {
    for (const [tx, ty] of [[x - 1, y - 1], [x, y - 1], [x - 1, y], [x, y]]) {
        const owner = world.claimAt(tx, ty);
        if (owner !== 0 && owner !== self) return true;
    }
    return false;
}
