// The page opens on the menu straight away. The game itself (Three.js and the
// simulation) is a separate download that starts in the background now, so it
// is usually ready by the time you press Start. (God scripts, and RxJS for
// them, load in their own sandboxes when a game starts.)
import type { Game, GameOptions } from './game';
import type * as THREE from 'three';
import { DEFAULT_PERSONA, DIFFICULTY_NAMES, PERSONAS, PERSONA_SCRIPTS } from './scripts';
import { SaveSlots } from './save/slots';
import { StartMenu } from './ui/menu';

const canvas = document.getElementById('app') as HTMLCanvasElement;
const engine = import('./game');

const slots = new SaveSlots();
let game: Game | null = null;
let renderer: THREE.WebGLRenderer | null = null;

// The start menu starts a new island or continues a save; "Play again" comes back to it.
const menu = new StartMenu(
    { personas: PERSONAS, difficultyNames: DIFFICULTY_NAMES, selected: DEFAULT_PERSONA },
    PERSONA_SCRIPTS.builder,
    (choice) => void startGame({ ...choice, onPlayAgain: backToMenu }),
    (slot) => {
        const file = slots.load(slot);
        if (file) void startGame({ ...file.options, snapshot: file.world, onPlayAgain: backToMenu });
    },
    slots,
);

async function startGame(options: GameOptions): Promise<void> {
    menu.setStatus('Loading…');
    let loaded: Awaited<typeof engine>;
    try {
        loaded = await engine;
    } catch (error) {
        console.error(error);
        menu.setStatus('The game could not be loaded. Check your connection and reload the page.');
        return;
    }
    const { Game, createRenderer } = loaded;
    menu.setStatus('');
    menu.hide();
    game?.dispose();
    // One renderer (one WebGL context) for the whole page; each game draws with it.
    renderer ??= createRenderer(canvas);
    game = new Game(renderer, canvas, options);
    game.start();
}

function backToMenu(): void {
    game?.dispose();
    game = null;
    renderer?.clear();
    menu.show();
}

menu.show();
