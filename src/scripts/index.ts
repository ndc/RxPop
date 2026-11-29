// Built-in god scripts. An AI-controlled tribe ({ kind: 'ai', persona }) runs
// the script named by its persona. Each is plain JavaScript, imported as text.
import builder from './builder.js?raw';

export const PERSONA_SCRIPTS: Record<string, string> = {
    builder,
};

export function personaScript(persona: string): string {
    const source = PERSONA_SCRIPTS[persona];
    if (source === undefined) throw new RangeError(`unknown persona "${persona}"`);
    return source;
}
