import type { ScriptFunction } from './host';

/**
 * Hardening for the inside of a script's sandbox (a Web Worker).
 *
 * A worker already has no page, no DOM, no localStorage and no cookies of its
 * own. These steps take away what it still has: the network, storage that
 * outlives it, other workers, and the channel back to the game (scripts act
 * only through `god`, recorded and checked by the game). Code can no longer be
 * made from strings, and a script may not contain `import`, so it can't load
 * code (or send anything) from elsewhere either.
 */

/** Worker globals a script must not reach. */
export const BLOCKED_GLOBALS: readonly string[] = [
    // the network
    'fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport',
    'importScripts', 'Request',
    // storage that outlives the sandbox, and the browser's other powers
    'indexedDB', 'caches', 'navigator', 'cookieStore', 'requestFileSystem', 'webkitRequestFileSystem',
    'Notification',
    // other workers and channels
    'Worker', 'SharedWorker', 'BroadcastChannel', 'MessageChannel',
    // the game's channel: the sandbox keeps its own references
    'postMessage', 'onmessage', 'onmessageerror',
];

/** Why `source` can't run in a sandbox, or null if it can. */
export function sourceProblem(source: string): string | null {
    // `import` is a reserved word, so outside strings and comments it can only be
    // import() (load code from any address) or a syntax error. Even in a string
    // it is refused: simple to check, and simple to explain.
    if (/\bimport\b/.test(source)) return 'scripts may not contain the word "import" (it could load code from the network)';
    return null;
}

/**
 * Make `names` unreachable from `scope`: removed from the scope and its
 * prototypes, then shadowed by a fixed `undefined` so nothing can put them back.
 */
export function removeGlobals(scope: object, names: readonly string[]): void {
    for (const name of names) {
        for (let o: object | null = scope; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
            if (Object.getOwnPropertyDescriptor(o, name)?.configurable) delete (o as Record<string, unknown>)[name];
        }
        try {
            Object.defineProperty(scope, name, { value: undefined, writable: false, configurable: false, enumerable: false });
        } catch {
            // already fixed in place by the platform; it was deleted above if it could be
        }
    }
}

/**
 * Lock this realm down and return the one way left to turn a script's source
 * into a function. Call once, in the sandbox, after taking any references the
 * sandbox itself needs (such as postMessage) and before running any script.
 */
export function lockDown(scope: object): (source: string) => ScriptFunction {
    const RealFunction = Function;
    removeGlobals(scope, BLOCKED_GLOBALS);

    // No code from strings: eval, Function, and the constructors every kind of
    // function can reach through `.constructor`.
    const refuse = function refuse(): never {
        throw new EvalError('scripts may not make code from strings');
    };
    const functionKinds = [
        function () {}, async function () {}, function* () {}, async function* () {},
    ].map((f) => Object.getPrototypeOf(f) as object);
    for (const proto of functionKinds) {
        Object.defineProperty(proto, 'constructor', { value: refuse, writable: false, configurable: false });
    }
    for (const name of ['eval', 'Function']) {
        Object.defineProperty(scope, name, { value: refuse, writable: false, configurable: false });
    }

    return (source) => {
        const problem = sourceProblem(source);
        if (problem) throw new SyntaxError(problem);
        return new RealFunction('god', 'rx', `"use strict";\n${source}`) as ScriptFunction;
    };
}
