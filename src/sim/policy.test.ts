import { describe, expect, it } from 'vitest';
import { Heightmap } from './heightmap';
import { Walker } from './walker';
import { World } from './world';
import { Building } from './building';
import { BuildingLevel } from './flatness';
import { RAID_AFTER_TICKS, chooseRaidTargets } from './combat';
import { DEFAULT_POLICY, PLAYER, POLICY_LIMITS, RIVAL, type TribePolicy, applyPolicy } from './tribe';
import { policySettings } from '../script/godApi';
import { replayOps } from '../script/runtime';

const world = () => new World(new Heightmap(16), 1, [{ kind: 'human' }, { kind: 'human' }]);

describe('applyPolicy', () => {
    it('applies the settings given, clamped and rounded, and ignores anything else', () => {
        const { policy, changed } = applyPolicy({ ...DEFAULT_POLICY }, {
            raidAfter: 9999, raidRange: 3.6, releaseShare: 0.1, colour: 'red',
        });
        expect(changed).toBe(true);
        expect(policy).toEqual({ raidAfter: POLICY_LIMITS.raidAfter[1], raidRange: 4, releaseShare: POLICY_LIMITS.releaseShare[0] });
    });

    it('changes nothing for non-numbers, NaN or no object at all', () => {
        for (const changes of [null, 7, 'x', {}, { raidAfter: NaN }, { raidRange: '5' }, { releaseShare: Infinity }]) {
            expect(applyPolicy({ ...DEFAULT_POLICY }, changes)).toEqual({ policy: DEFAULT_POLICY, changed: false });
        }
    });
});

describe('World.setPolicy', () => {
    it('changes one tribe\'s policy, free of charge', () => {
        const w = world();
        const mana = w.tribes[RIVAL].mana;
        expect(w.setPolicy(RIVAL, { raidRange: 20 })).toEqual({ ok: true, cost: 0 });
        expect(w.tribes[RIVAL].policy).toEqual({ ...DEFAULT_POLICY, raidRange: 20 });
        expect(w.tribes[PLAYER].policy).toEqual(DEFAULT_POLICY);
        expect(w.tribes[RIVAL].mana).toBe(mana);
        expect(w.setPolicy(RIVAL, {})).toEqual({ ok: false, cost: 0, reason: 'target' });
    });

    it('keeps policies through a save, and reads older saves as the default', () => {
        const w = world();
        w.setPolicy(PLAYER, { raidAfter: 200, releaseShare: 0.7 });
        const snapshot = JSON.parse(JSON.stringify(w.snapshot()));
        expect(World.fromSnapshot(snapshot).tribes[PLAYER].policy).toEqual({ ...DEFAULT_POLICY, raidAfter: 200, releaseShare: 0.7 });
        delete snapshot.tribes[PLAYER].policy;
        expect(World.fromSnapshot(snapshot).tribes[PLAYER].policy).toEqual(DEFAULT_POLICY);
    });
});

describe('policies in play', () => {
    const policyOf = (p: Partial<TribePolicy>) => () => ({ ...DEFAULT_POLICY, ...p });

    it('raidRange decides how far raiders look', () => {
        const far = new Building(1, 15, 5, BuildingLevel.Hut, 1, RIVAL); // 10 tiles away
        const w = new Walker(2, 5, 5);
        w.homelessTicks = RAID_AFTER_TICKS;
        chooseRaidTargets([w], [far], policyOf({ raidRange: 9 }));
        expect(w.seeking).toBeNull();
        chooseRaidTargets([w], [far], policyOf({ raidRange: 10 }));
        expect(w.seeking).toEqual({ tx: 15, ty: 5 });
    });

    it('raidAfter decides how long walkers look for a home first', () => {
        const near = new Building(1, 7, 5, BuildingLevel.Hut, 1, RIVAL);
        const w = new Walker(2, 5, 5);
        w.homelessTicks = 100;
        chooseRaidTargets([w], [near], policyOf({ raidAfter: 101 }));
        expect(w.seeking).toBeNull();
        chooseRaidTargets([w], [near], policyOf({ raidAfter: 100 }));
        expect(w.seeking).toEqual({ tx: 7, ty: 5 });
    });

    it('releaseShare decides how many people a full building sends out', () => {
        const map = new Heightmap(16);
        for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8]]) map.raise(x, y); // a one-tile island: a hut, never more
        const w = new World(map, 1, [{ kind: 'human' }]);
        w.setPolicy(PLAYER, { releaseShare: 0.75 });
        w.buildings.push(new Building(1, 7, 7, BuildingLevel.Hut, 3, PLAYER));
        for (let t = 0; t < 200 && w.walkers.length === 0; t++) w.step();
        expect(w.walkers[0]?.strength).toBe(3); // 3 of the full hut's 4
    });
});

describe('policy ops from a sandbox', () => {
    it('keeps only numeric settings as plain data', () => {
        expect(policySettings({ raidRange: 4, releaseShare: '0.5', extra: 1, get raidAfter() { throw new Error('no'); } }))
            .toEqual({ raidRange: 4 });
        expect(policySettings(null)).toEqual({});
    });

    it('are checked again when replayed', () => {
        const w = world();
        const api = w.god(RIVAL);
        api.beginTick();
        expect(replayOps(api, [
            { kind: 'policy', changes: 'raidRange=0', ok: true },
            { kind: 'policy', changes: { raidRange: 2, evil: () => 1 }, ok: true },
        ])).toBe(true);
        expect(w.tribes[RIVAL].policy.raidRange).toBe(2);
        expect(api.policy).toEqual(w.tribes[RIVAL].policy);
        expect(api.policy).not.toBe(w.tribes[RIVAL].policy); // a copy
    });
});
