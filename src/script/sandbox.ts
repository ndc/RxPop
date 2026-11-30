import type { FromSandbox, ToSandbox } from './protocol';
import { ScriptRuntime } from './runtime';
import { type ScriptFunction, compileScript } from './host';

/**
 * The inside of a script's sandbox: answers the game's requests (see
 * protocol.ts) by running one ScriptRuntime. The Web Worker (script.worker.ts)
 * feeds it its messages; tests call it directly.
 *
 * Returns the message handler. `reply` sends a message back to the game;
 * `compile` turns a script's source into its function (see lockdown.ts).
 */
export function createSandbox(
    rx: unknown,
    reply: (message: FromSandbox) => void,
    compile: (source: string) => ScriptFunction = compileScript,
): (message: ToSandbox) => void {
    let runtime: ScriptRuntime | null = null;
    return (message) => {
        switch (message.type) {
            case 'start': {
                runtime = new ScriptRuntime(message.tribe, message.source, rx, compile);
                reply({ type: 'reply', id: message.id, ...runtime.start(message.snapshot) });
                break;
            }
            case 'run': {
                const result = runtime ? runtime.tick(message.snapshot, message.events) : { ops: [], state: 'stopped' as const };
                reply({ type: 'reply', id: message.id, ...result });
                break;
            }
        }
    };
}
