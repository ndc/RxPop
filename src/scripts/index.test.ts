import { describe, expect, it } from 'vitest';
import { PERSONA_SCRIPTS, controllerSource } from '.';

describe('controllerSource', () => {
    it('gives the script each kind of controller plays', () => {
        expect(controllerSource({ kind: 'human' })).toBeNull();
        expect(controllerSource({ kind: 'script', source: 'god.log(1);' })).toBe('god.log(1);');
        expect(controllerSource({ kind: 'ai', persona: 'builder' })).toBe(PERSONA_SCRIPTS.builder);
    });

    it('refuses a persona that does not exist', () => {
        expect(() => controllerSource({ kind: 'ai', persona: 'nobody' })).toThrow(RangeError);
    });
});
