import { describe, expect, it } from 'vitest';
import { originChecker } from './origins';

describe('originChecker', () => {
    it('allows every page when nothing is set', () => {
        expect(originChecker(undefined)('https://anywhere.example')).toBe(true);
        expect(originChecker(' , ')(undefined)).toBe(true);
    });

    it('allows only the listed origins once set', () => {
        const allowed = originChecker('https://example.com/, https://WWW.example.com');
        expect(allowed('https://example.com')).toBe(true);
        expect(allowed('https://www.example.com')).toBe(true);
        expect(allowed('http://example.com')).toBe(false); // a different origin
        expect(allowed('https://evil.example')).toBe(false);
        expect(allowed(undefined)).toBe(false); // not a browser page
    });
});
