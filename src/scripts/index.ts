// Built-in god scripts. An AI-controlled tribe ({ kind: 'ai', persona }) runs
// the script named by its persona. Each is plain JavaScript, imported as text.
import builder from './builder.js?raw';
import type { Controller } from '../sim/tribe';

export const PERSONA_SCRIPTS: Record<string, string> = {
    builder,
};

export function personaScript(persona: string): string {
    const source = PERSONA_SCRIPTS[persona];
    if (source === undefined) throw new RangeError(`unknown persona "${persona}"`);
    return source;
}

/** The script a tribe's controller plays: its own source, its persona's, or null for a human. */
export function controllerSource(controller: Controller): string | null {
    if (controller.kind === 'script') return controller.source;
    if (controller.kind === 'ai') return personaScript(controller.persona);
    return null;
}
