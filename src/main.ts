import * as THREE from 'three';
import { Game } from './game';
import { PERSONA_SCRIPTS } from './scripts';
import { type MenuChoice, StartMenu } from './ui/menu';

const canvas = document.getElementById('app') as HTMLCanvasElement;
// One renderer (one WebGL context) for the whole page; each game draws with it.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

let game: Game | null = null;

// The start menu picks the island and the rival; "Play again" comes back to it.
const menu = new StartMenu(Object.keys(PERSONA_SCRIPTS), (choice) => startGame(choice));

function startGame(choice: MenuChoice): void {
    menu.hide();
    game?.dispose();
    game = new Game(renderer, canvas, { ...choice, onPlayAgain: backToMenu });
    game.start();
}

function backToMenu(): void {
    game?.dispose();
    game = null;
    renderer.clear();
    menu.show();
}

menu.show();
