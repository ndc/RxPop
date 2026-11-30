import { describe, expect, it } from 'vitest';
import { removeGlobals, sourceProblem } from './lockdown';
import { PERSONA_SCRIPTS } from '../scripts';
import defender from '../scripts/examples/defender.js?raw';
import gardener from '../scripts/examples/gardener.js?raw';

describe('sourceProblem', () => {
    it('refuses scripts that could load code', () => {
        expect(sourceProblem(`import('https://example.com/x.js')`)).toMatch(/import/);
        expect(sourceProblem(`import  /* sneaky */ ('x')`)).toMatch(/import/);
        expect(sourceProblem(`god.log("import")`)).toMatch(/import/); // even in a string: simple to explain
    });

    it('accepts the built-in and example scripts', () => {
        for (const source of [...Object.values(PERSONA_SCRIPTS), defender, gardener]) expect(sourceProblem(source)).toBeNull();
    });

    it('accepts everything else, including words that merely contain it', () => {
        expect(sourceProblem(`const important = 1; const reimported = 2; god.log(important + reimported);`)).toBeNull();
        expect(sourceProblem(`god.on('tick', () => god.raise(1, 1));`)).toBeNull();
    });
});

describe('removeGlobals', () => {
    it('removes names from a scope and its prototypes, and keeps them out', () => {
        const proto = { fetch: () => 'network' };
        const scope = Object.create(proto) as Record<string, unknown>;
        scope.WebSocket = class {};
        removeGlobals(scope, ['fetch', 'WebSocket']);
        expect(scope.fetch).toBeUndefined();
        expect(scope.WebSocket).toBeUndefined();
        expect('fetch' in proto).toBe(false);
        expect(() => { 'use strict'; scope.fetch = () => 'back'; }).toThrow(TypeError);
        expect(() => Object.defineProperty(scope, 'fetch', { value: 1 })).toThrow(TypeError);
    });
});
