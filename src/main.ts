import * as THREE from 'three';
import { Game } from './game';

const canvas = document.getElementById('app') as HTMLCanvasElement;
// One renderer (one WebGL context) for the whole page; each game draws with it.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const game = new Game(renderer, canvas, {
    mapSize: 48,
    seed: 7,
    rivalPersona: 'builder',
    // For now playing again reloads the page: a fresh game with the same seed.
    onPlayAgain: () => window.location.reload(),
});
game.start();
