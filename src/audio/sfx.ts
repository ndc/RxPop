import type { PowerKind } from '../sim/powers';

/** localStorage key for the mute setting. */
export const MUTE_STORAGE_KEY = 'muted';
const MASTER_VOLUME = 0.35;

/** Minimum gap (ms) between two plays of the same sound, so busy moments don't turn into noise. */
const MIN_GAP_MS: Record<string, number> = {
    shape: 40, denied: 150, fight: 140, drown: 250, beacon: 200, earthquake: 400, swamp: 300, flood: 800,
    captured: 300, lost: 400, attacked: 600, victory: 0, defeat: 0,
};

/**
 * Sound effects, synthesized with the Web Audio API: no audio files, every
 * sound is a few oscillators or a burst of filtered noise. Browsers only allow
 * audio after the player has clicked or pressed a key, so call `unlock()`
 * from such an event; until then (or when muted) every sound is silently skipped.
 */
export class Sfx {
    private context: AudioContext | null = null;
    private master: GainNode | null = null;
    private noise: AudioBuffer | null = null;
    private mutedValue: boolean;
    private readonly lastPlayed = new Map<string, number>();

    constructor() {
        this.mutedValue = loadMuted();
    }

    get muted(): boolean {
        return this.mutedValue;
    }

    toggleMute(): boolean {
        this.mutedValue = !this.mutedValue;
        saveMuted(this.mutedValue);
        if (this.master) this.master.gain.value = this.mutedValue ? 0 : MASTER_VOLUME;
        return this.mutedValue;
    }

    /** Create or resume the audio context. Call from a click or key press. */
    unlock(): void {
        if (!this.context) {
            const Context = globalThis.AudioContext as typeof AudioContext | undefined;
            if (!Context) return; // no Web Audio (e.g. tests): stay silent
            this.context = new Context();
            this.master = this.context.createGain();
            this.master.gain.value = this.mutedValue ? 0 : MASTER_VOLUME;
            this.master.connect(this.context.destination);
            this.noise = makeNoise(this.context);
        }
        if (this.context.state === 'suspended') void this.context.resume();
    }

    dispose(): void {
        void this.context?.close();
        this.context = null;
    }

    // --- The sounds -------------------------------------------------------------

    /** You raised or lowered land: a short blip, rising or falling. */
    shape(up: boolean): void {
        this.play('shape', (t) => this.tone(t, up ? 420 : 320, up ? 620 : 220, 0.07, 'triangle', 0.25));
    }

    /** An action was refused for lack of mana. */
    denied(): void {
        this.play('denied', (t) => this.tone(t, 160, 130, 0.12, 'square', 0.08));
    }

    /** Walkers fought. */
    fight(): void {
        this.play('fight', (t) => this.noiseBurst(t, 0.06, 1800, 0.18));
    }

    /** Someone was lost to the sea: a splash and a falling gulp. */
    drown(): void {
        this.play('drown', (t) => {
            this.noiseBurst(t, 0.25, 2500, 0.15, 400);
            this.tone(t, 500, 180, 0.12, 'sine', 0.12);
        });
    }

    power(kind: PowerKind): void {
        this.play(kind, (t) => {
            switch (kind) {
                case 'beacon': // a bright two-note chime
                    this.tone(t, 880, 880, 0.25, 'sine', 0.2);
                    this.tone(t + 0.09, 1320, 1320, 0.3, 'sine', 0.15);
                    break;
                case 'earthquake': // a long low rumble
                    this.noiseBurst(t, 1.2, 180, 0.7);
                    this.tone(t, 55, 38, 1.1, 'sawtooth', 0.12);
                    break;
                case 'swamp': // a slow, sinking gloop
                    this.tone(t, 260, 90, 0.45, 'sine', 0.3);
                    this.tone(t + 0.12, 200, 70, 0.4, 'sine', 0.2);
                    break;
                case 'flood': // a rushing sweep of water
                    this.noiseBurst(t, 1.6, 900, 0.45, 300);
                    break;
            }
        });
    }

    /** You captured a building: a rising pair of notes. */
    captured(): void {
        this.play('captured', (t) => {
            this.tone(t, 523, 523, 0.18, 'triangle', 0.22);
            this.tone(t + 0.12, 784, 784, 0.28, 'triangle', 0.22);
        });
    }

    /** You lost a building: a falling pair of notes. */
    lost(): void {
        this.play('lost', (t) => {
            this.tone(t, 392, 392, 0.2, 'triangle', 0.22);
            this.tone(t + 0.14, 262, 247, 0.35, 'triangle', 0.22);
        });
    }

    /** One of your buildings is under attack: a soft warning ping. */
    attacked(): void {
        this.play('attacked', (t) => this.tone(t, 660, 600, 0.18, 'sine', 0.15));
    }

    victory(): void {
        this.play('victory', (t) => [523, 659, 784, 1047].forEach((f, i) => this.tone(t + i * 0.13, f, f, 0.35, 'triangle', 0.22)));
    }

    defeat(): void {
        this.play('defeat', (t) => [392, 330, 262, 196].forEach((f, i) => this.tone(t + i * 0.18, f, f * 0.97, 0.45, 'triangle', 0.22)));
    }

    // --- Building blocks ----------------------------------------------------------

    /** Play `sound` now unless muted, locked, or played too recently. */
    private play(sound: string, make: (startTime: number) => void): void {
        if (this.mutedValue || !this.context || this.context.state !== 'running') return;
        const now = performance.now();
        const last = this.lastPlayed.get(sound) ?? -Infinity;
        if (now - last < (MIN_GAP_MS[sound] ?? 100)) return;
        this.lastPlayed.set(sound, now);
        make(this.context.currentTime);
    }

    /** One oscillator note gliding from `from` to `to` Hz, with a quick fade in and out. */
    private tone(t: number, from: number, to: number, duration: number, type: OscillatorType, volume: number): void {
        const ctx = this.context!;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(from, t);
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        osc.connect(gain).connect(this.master!);
        osc.start(t);
        osc.stop(t + duration + 0.02);
    }

    /** A burst of white noise through a low-pass filter (optionally sweeping down to `toCutoff`). */
    private noiseBurst(t: number, duration: number, cutoff: number, volume: number, toCutoff?: number): void {
        const ctx = this.context!;
        const source = ctx.createBufferSource();
        source.buffer = this.noise;
        source.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(cutoff, t);
        if (toCutoff) filter.frequency.exponentialRampToValueAtTime(toCutoff, t + duration);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(volume, t + Math.min(0.05, duration / 4));
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        source.connect(filter).connect(gain).connect(this.master!);
        source.start(t);
        source.stop(t + duration + 0.02);
    }
}

/** One second of white noise, reused by every noisy sound. */
function makeNoise(ctx: AudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Sound only: not part of the simulation, so Math.random is fine here.
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
}

function loadMuted(): boolean {
    try {
        return localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
}

function saveMuted(muted: boolean): void {
    try {
        localStorage.setItem(MUTE_STORAGE_KEY, String(muted));
    } catch {
        // storage blocked: the setting just isn't remembered
    }
}
