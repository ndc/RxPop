// Built-in god scripts. An AI-controlled tribe ({ kind: 'ai', persona }) runs
// the script named by its persona. Each is plain JavaScript, imported as text.
import seedling from './seedling.js?raw';
import builder from './builder.js?raw';
import warlord from './warlord.js?raw';
import tyrant from './tyrant.js?raw';
import type { Controller } from '../sim/tribe';

export const PERSONA_SCRIPTS: Record<string, string> = {
    seedling,
    builder,
    warlord,
    tyrant,
};

/** A built-in rival as the start menu offers it. */
export interface Persona {
    /** Key into PERSONA_SCRIPTS, and what a save stores. */
    name: string;
    label: string;
    /** 1 is the easiest. */
    difficulty: number;
    /** One line on how it plays. */
    blurb: string;
}

/** What each difficulty is called on the menu. */
export const DIFFICULTY_NAMES: Readonly<Record<number, string>> = { 1: 'easy', 2: 'normal', 3: 'hard', 4: 'brutal' };

/** The built-in rivals, easiest first. */
export const PERSONAS: readonly Persona[] = [
    { name: 'seedling', label: 'Seedling', difficulty: 1, blurb: 'Tends its land slowly, casts no powers, and rarely raids.' },
    { name: 'builder', label: 'Builder', difficulty: 2, blurb: 'Grows its towns patiently, defends them, and strikes now and then.' },
    { name: 'warlord', label: 'Warlord', difficulty: 3, blurb: 'Builds like the builder, then sends its strongest walkers to take your towns.' },
    { name: 'tyrant', label: 'Tyrant', difficulty: 4, blurb: 'Fast and ruthless: grows while behind, attacks all out once ahead, and swamps your towns.' },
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
