// The page opens on the menu straight away. The game itself (Three.js and the
// simulation) is a separate download that starts in the background now, so it
// is usually ready by the time you press Start. (God scripts, and RxJS for
// them, load in their own sandboxes when a game starts.)
import type { Game, GameOptions } from './game';
import type * as THREE from 'three';
import { DEFAULT_PERSONA, PERSONAS, PERSONA_SCRIPTS } from './scripts';
import { SaveSlots } from './save/slots';
import { StartMenu } from './ui/menu';
import { OnlineSession, gameServerSetting, serverUrl } from './net/session';

const canvas = document.getElementById('app') as HTMLCanvasElement;
const engine = import('./game');

const slots = new SaveSlots();
let game: Game | null = null;
let renderer: THREE.WebGLRenderer | null = null;

// The start menu starts a new island or continues a save; "Play again" comes back to it.
const menu = new StartMenu(
    { personas: PERSONAS, selected: DEFAULT_PERSONA },
    PERSONA_SCRIPTS.builder,
    (choice) => void startGame({ ...choice, onPlayAgain: backToMenu }),
    (slot) => {
        const file = slots.load(slot);
        if (file) void startGame({ ...file.options, snapshot: file.world, onPlayAgain: backToMenu });
    },
    slots,
);

// Online games: host a room or join one by its code, wait on the menu for the
// other player, then play. The game server sits next to the page (see deploy/).
let waiting: OnlineSession | null = null;
menu.enableOnline({
    host: (settings) => goOnline((session) => session.host(settings)),
    join: (code) => goOnline((session) => session.join(code)),
    cancel: () => {
        waiting?.close();
        waiting = null;
        menu.setOnlineStatus('', false);
    },
});

function goOnline(begin: (session: OnlineSession) => void): void {
    waiting?.close();
    let address: string;
    try {
        address = serverUrl(location.href, gameServerSetting(document, import.meta.env.VITE_GAME_SERVER));
    } catch (error) {
        menu.setOnlineStatus(String(error instanceof Error ? error.message : error), false);
        return;
    }
    const session = OnlineSession.connect(address);
    waiting = session;
    menu.setOnlineStatus('Connecting…', true);
    session.listener = {
        room: (code, tribe) => {
            if (tribe === 0) menu.setOnlineStatus('Tell your friend this code. The game starts when they join:', true, code);
            else menu.setOnlineStatus('Joined. Starting…', true);
        },
        start: (settings, snapshot) => {
            waiting = null;
            menu.setOnlineStatus('', false);
            void startGame({
                ...settings,
                rivalPersona: 'online',
                snapshot,
                localTribe: session.tribe ?? 0,
                online: session,
                onPlayAgain: backToMenu,
            });
        },
        end: (why) => {
            if (waiting !== session) return;
            waiting = null;
            const text = why.kind === 'error' ? `Couldn't start: ${why.reason}.`
                : why.kind === 'left' ? 'The other player left.'
                    : 'Couldn\'t reach the game server.';
            menu.setOnlineStatus(text, false);
        },
    };
    begin(session);
}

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
