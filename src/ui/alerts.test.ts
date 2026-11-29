import { describe, expect, it } from 'vitest';
import { alertsFor } from './alerts';
import { PLAYER, RIVAL } from '../sim/tribe';
import type { GameEvent } from '../sim/world';

const raid = (result: 'captured' | 'repelled' | 'razed', attacker: number, defender: number): GameEvent =>
    ({ kind: 'raid', tx: 10, ty: 12, result, attacker, defender });

describe('alertsFor', () => {
    it('warns when the viewer\'s buildings are attacked, captured or destroyed', () => {
        const alerts = alertsFor([raid('repelled', RIVAL, PLAYER), raid('captured', RIVAL, PLAYER), raid('razed', RIVAL, PLAYER)], PLAYER);
        expect(alerts.map((a) => a.tone)).toEqual(['bad', 'bad', 'bad']);
        expect(alerts.map((a) => a.text)).toEqual([
            'Raiders are attacking your building', 'Your building was captured!', 'Your building was destroyed',
        ]);
        expect(alerts[1]).toMatchObject({ tx: 10, ty: 12 });
    });

    it('celebrates the viewer\'s own captures, but not failed attacks', () => {
        const alerts = alertsFor([raid('captured', PLAYER, RIVAL), raid('repelled', PLAYER, RIVAL)], PLAYER);
        expect(alerts).toHaveLength(1);
        expect(alerts[0]).toMatchObject({ tone: 'good', text: 'You captured a rival building' });
    });

    it('reports powers cast by others, not by the viewer', () => {
        const events: GameEvent[] = [
            { kind: 'power', power: 'beacon', tx: 3, ty: 4, tribe: RIVAL },
            { kind: 'power', power: 'beacon', tx: 5, ty: 6, tribe: PLAYER },
        ];
        expect(alertsFor(events, PLAYER)).toEqual([
            { key: `power:${RIVAL}:beacon`, text: 'The rival planted a beacon', tone: 'info', tx: 3, ty: 4 },
        ]);
    });

    it('ignores fights and terraforming (those show as effects on the map)', () => {
        const events: GameEvent[] = [
            { kind: 'fight', x: 1, y: 1 },
            { kind: 'terraform', x: 2, y: 2, action: 'raise', tribe: RIVAL },
        ];
        expect(alertsFor(events, PLAYER)).toEqual([]);
    });

    it('gives repeated attacks on the same area the same key, so they merge', () => {
        const [a] = alertsFor([raid('repelled', RIVAL, PLAYER)], PLAYER);
        const [b] = alertsFor([{ ...raid('repelled', RIVAL, PLAYER), tx: 11 } as GameEvent], PLAYER);
        expect(a.key).toBe(b.key);
    });
});

describe('rival power alerts', () => {
    it('warn about harmful powers and inform about beacons', () => {
        const cast = (power: 'beacon' | 'earthquake' | 'swamp' | 'flood'): GameEvent =>
            ({ kind: 'power', power, tx: 1, ty: 1, tribe: RIVAL });
        const alerts = alertsFor([cast('earthquake'), cast('swamp'), cast('flood'), cast('beacon')], PLAYER);
        expect(alerts.map((a) => [a.text, a.tone])).toEqual([
            ['The rival caused an earthquake!', 'bad'],
            ['The rival made a swamp', 'bad'],
            ['The rival flooded the land!', 'bad'],
            ['The rival planted a beacon', 'info'],
        ]);
    });
});
