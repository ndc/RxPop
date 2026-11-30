// Built-in god scripts. An AI-controlled tribe ({ kind: 'ai', persona }) runs
// the script named by its persona. Each is plain JavaScript, imported as text.
import hermit from './hermit.js?raw';
import builder from './builder.js?raw';
import raider from './raider.js?raw';
import strangler from './strangler.js?raw';
import type { Controller } from '../sim/tribe';

export const PERSONA_SCRIPTS: Record<string, string> = {
    hermit,
    builder,
    raider,
    strangler,
};

/** A built-in rival as the start menu offers it. */
export interface Persona {
    /** Key into PERSONA_SCRIPTS, and what a save stores. */
    name: string;
    label: string;
    /** A few words on how it plays, shown beside its name on the menu. */
    style: string;
}

/**
 * The built-in rivals. They are named for how they play, and listed from the
 * one that does least to you to the one that does most (the ladder play-test,
 * `npm run playtest`, checks each beats the one before it).
 */
export const PERSONAS: readonly Persona[] = [
    { name: 'hermit', label: 'Hermit', style: 'keeps to itself, casts nothing' },
    { name: 'builder', label: 'Builder', style: 'grows its towns, strikes now and then' },
    { name: 'raider', label: 'Raider', style: 'sends walkers to take your towns' },
    { name: 'strangler', label: 'Strangler', style: 'swamps your towns, raids once ahead' },
];

/** The rival the menu picks unless you choose another. */
export const DEFAULT_PERSONA = 'builder';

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
