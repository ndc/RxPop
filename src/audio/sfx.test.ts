import { describe, expect, it } from 'vitest';
import { Sfx } from './sfx';

describe('Sfx', () => {
    it('is silent and harmless where there is no Web Audio (e.g. tests, old browsers)', () => {
        const sfx = new Sfx();
        sfx.unlock();
        expect(() => {
            sfx.shape(true);
            sfx.power('earthquake');
            sfx.fight();
            sfx.victory();
            sfx.dispose();
        }).not.toThrow();
    });

    it('toggles mute', () => {
        const sfx = new Sfx();
        const before = sfx.muted;
        expect(sfx.toggleMute()).toBe(!before);
        expect(sfx.toggleMute()).toBe(before);
    });
});
