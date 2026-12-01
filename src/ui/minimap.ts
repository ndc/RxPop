import type { GameEvent, World } from '../sim/world';
import { PLAYER, type TribeId } from '../sim/tribe';
import { tribeCss } from '../render/paint';

/** Minimap size on screen, in CSS pixels. */
const SIZE = 168;
/** How often dots and pings are redrawn (ms). The land is redrawn only when it changes. */
const REFRESH_MS = 100;
/** How long a ping ring lasts (ms). */
const PING_MS = 1600;

const SEA = [32, 74, 118];
const SWAMP = [86, 96, 58];
/** Land colours by height step 1..8: sand, greens, rock, snow. */
const LAND = [
    [214, 198, 140], [110, 170, 82], [92, 155, 70], [76, 138, 60],
    [66, 120, 54], [128, 122, 112], [150, 145, 138], [235, 238, 240],
];

interface Ping {
    tx: number;
    ty: number;
    colour: string;
    born: number;
}

/**
 * A small map of the whole island in the bottom-right corner: land shaded by
 * height, sea and swamp, buildings and walkers as dots in their tribe's colour,
 * the camera's view as an outline, and pings where fights and raids happen.
 * Click (or drag) on it to move the camera there.
 */
export class Minimap {
    private readonly root: HTMLCanvasElement;
    private readonly ctx: CanvasRenderingContext2D;
    /** The land, one pixel per tile, redrawn when the land changes. */
    private readonly land: HTMLCanvasElement;
    private readonly landCtx: CanvasRenderingContext2D;
    private drawnLand = '';
    private lastRefresh = -Infinity;
    private readonly pings: Ping[] = [];

    constructor(
        private readonly mapSize: number,
        onFocus: (tx: number, ty: number) => void,
        parent: HTMLElement = document.body,
    ) {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        this.root = document.createElement('canvas');
        this.root.className = 'minimap';
        this.root.width = SIZE * ratio;
        this.root.height = SIZE * ratio;
        this.root.title = 'Click to look there';
        this.ctx = this.root.getContext('2d')!;
        this.ctx.scale(ratio, ratio);
        parent.appendChild(this.root);

        this.land = document.createElement('canvas');
        this.land.width = mapSize;
        this.land.height = mapSize;
        this.landCtx = this.land.getContext('2d')!;

        // Click or drag to move the camera.
        const jump = (e: PointerEvent): void => {
            const rect = this.root.getBoundingClientRect();
            const tx = Math.floor(((e.clientX - rect.left) / rect.width) * mapSize);
            const ty = Math.floor(((e.clientY - rect.top) / rect.height) * mapSize);
            onFocus(Math.max(0, Math.min(mapSize - 1, tx)), Math.max(0, Math.min(mapSize - 1, ty)));
        };
        this.root.addEventListener('pointerdown', (e) => {
            this.root.setPointerCapture(e.pointerId);
            jump(e);
        });
        this.root.addEventListener('pointermove', (e) => {
            if (this.root.hasPointerCapture(e.pointerId)) jump(e);
        });
    }

    /** Add pings for a tick's fights and raids; raids on `you` show in alarm red. */
    addEvents(events: readonly GameEvent[], now: number, you: TribeId = PLAYER): void {
        for (const e of events) {
            if (e.kind === 'fight') this.pings.push({ tx: e.x, ty: e.y, colour: '#fff3b0', born: now });
            if (e.kind === 'raid') {
                const colour = e.defender === you ? '#ff6a5a' : tribeCss(e.attacker);
                this.pings.push({ tx: e.tx + 0.5, ty: e.ty + 0.5, colour, born: now });
            }
        }
        if (this.pings.length > 40) this.pings.splice(0, this.pings.length - 40);
    }

    /**
     * Redraw. `view` is the camera's footprint on the ground: four points in
     * tile coordinates, in order around the outline.
     */
    update(world: World, now: number, view: Array<{ x: number; y: number }>): void {
        if (now - this.lastRefresh < REFRESH_MS) return;
        this.lastRefresh = now;
        const scale = SIZE / this.mapSize;
        const ctx = this.ctx;

        const landKey = `${world.heightmap.version}:${world.swampVersion}`;
        if (landKey !== this.drawnLand) {
            this.drawLand(world);
            this.drawnLand = landKey;
        }
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.land, 0, 0, SIZE, SIZE);

        // Buildings: squares, bigger for bigger buildings.
        for (const b of world.buildings) {
            const s = 1.5 + b.level;
            ctx.fillStyle = tribeCss(b.tribe);
            ctx.fillRect((b.tx + 0.5) * scale - s / 2, (b.ty + 0.5) * scale - s / 2, s, s);
        }
        // Walkers: small dots, with a light rim so they show on any colour.
        for (const w of world.walkers) {
            ctx.fillStyle = '#ffffffaa';
            ctx.fillRect(w.x * scale - 1.5, w.y * scale - 1.5, 3, 3);
            ctx.fillStyle = tribeCss(w.tribe);
            ctx.fillRect(w.x * scale - 1, w.y * scale - 1, 2, 2);
        }

        // Pings: rings that grow and fade.
        for (let i = this.pings.length - 1; i >= 0; i--) {
            const p = this.pings[i];
            const t = (now - p.born) / PING_MS;
            if (t >= 1) {
                this.pings.splice(i, 1);
                continue;
            }
            ctx.globalAlpha = 1 - t;
            ctx.strokeStyle = p.colour;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(p.tx * scale, p.ty * scale, 2 + t * 9, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.globalAlpha = 1;

        // The camera's view.
        if (view.length === 4) {
            ctx.strokeStyle = '#ffffffcc';
            ctx.lineWidth = 1;
            ctx.beginPath();
            view.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * scale, p.y * scale) : ctx.lineTo(p.x * scale, p.y * scale)));
            ctx.closePath();
            ctx.stroke();
        }
    }

    private drawLand(world: World): void {
        const map = world.heightmap;
        const image = this.landCtx.createImageData(this.mapSize, this.mapSize);
        for (let ty = 0; ty < this.mapSize; ty++) {
            for (let tx = 0; tx < this.mapSize; tx++) {
                const lowest = Math.min(map.get(tx, ty), map.get(tx + 1, ty), map.get(tx, ty + 1), map.get(tx + 1, ty + 1));
                const highest = Math.max(map.get(tx, ty), map.get(tx + 1, ty), map.get(tx, ty + 1), map.get(tx + 1, ty + 1));
                const colour = world.isSwamp(tx, ty) ? SWAMP
                    : highest === 0 ? SEA
                    : LAND[Math.min(LAND.length - 1, Math.max(0, lowest === 0 ? 0 : highest - 1))];
                const i = (ty * this.mapSize + tx) * 4;
                image.data[i] = colour[0];
                image.data[i + 1] = colour[1];
                image.data[i + 2] = colour[2];
                image.data[i + 3] = 255;
            }
        }
        this.landCtx.putImageData(image, 0, 0);
    }
}
