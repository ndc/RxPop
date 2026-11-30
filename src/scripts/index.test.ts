import { describe, expect, it } from 'vitest';
import { DEFAULT_PERSONA, DIFFICULTY_NAMES, PERSONAS, PERSONA_SCRIPTS, controllerSource } from '.';

describe('the persona ladder', () => {
    it('gives every persona a script, and lists every script once', () => {
        const names = PERSONAS.map((p) => p.name);
        expect(new Set(names).size).toBe(names.length);
        expect([...names].sort()).toEqual(Object.keys(PERSONA_SCRIPTS).sort());
    });

    it('runs from easiest to hardest, each with a named difficulty', () => {
        const levels = PERSONAS.map((p) => p.difficulty);
        expect(levels).toEqual([...levels].sort((a, b) => a - b));
        for (const level of levels) expect(DIFFICULTY_NAMES[level]).toBeTruthy();
    });

    it('starts on the builder, the rival saved games were made with', () => {
        expect(DEFAULT_PERSONA).toBe('builder');
        expect(PERSONAS.some((p) => p.name === DEFAULT_PERSONA)).toBe(true);
    });
});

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
