import * as THREE from 'three';
import { Game, type GameOptions } from './game';
import { PERSONA_SCRIPTS } from './scripts';
import { SaveSlots } from './save/slots';
import { StartMenu } from './ui/menu';

const canvas = document.getElementById('app') as HTMLCanvasElement;
// One renderer (one WebGL context) for the whole page; each game draws with it.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const slots = new SaveSlots();
let game: Game | null = null;

// The start menu starts a new island or continues a save; "Play again" comes back to it.
const menu = new StartMenu(
    Object.keys(PERSONA_SCRIPTS),
    (choice) => startGame({ ...choice, onPlayAgain: backToMenu }),
    (slot) => {
        const file = slots.load(slot);
        if (file) startGame({ ...file.options, snapshot: file.world, onPlayAgain: backToMenu });
    },
    slots,
);

function startGame(options: GameOptions): void {
    menu.hide();
    game?.dispose();
    game = new Game(renderer, canvas, options);
    game.start();
}

function backToMenu(): void {
    game?.dispose();
    game = null;
    renderer.clear();
    menu.show();
}

menu.show();
