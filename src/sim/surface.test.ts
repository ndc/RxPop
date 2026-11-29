import { describe, expect, it } from 'vitest';
import { Heightmap, generateIsland, mulberry32 } from './heightmap';
import { surfaceHeight } from './surface';
import { HEIGHT_SCALE, TerrainMesh } from '../render/terrainMesh';

describe('surfaceHeight', () => {
    it('matches the corner heights exactly at corners', () => {
        const map = generateIsland(16, 2);
        for (let y = 0; y <= map.size; y++) {
            for (let x = 0; x <= map.size; x++) {
                expect(surfaceHeight(map, x, y)).toBeCloseTo(map.get(x, y));
            }
        }
    });

    it('is flat on a flat tile', () => {
        const map = new Heightmap(4);
        for (const [x, y] of [[1, 1], [2, 1], [1, 2], [2, 2]]) map.raise(x, y);
        expect(surfaceHeight(map, 1.5, 1.5)).toBeCloseTo(1);
        expect(surfaceHeight(map, 1.1, 1.9)).toBeCloseTo(1);
    });

    it('makes a sharp peak under a single raised corner', () => {
        const map = new Heightmap(4);
        map.raise(2, 2);
        expect(surfaceHeight(map, 2, 2)).toBeCloseTo(1);
        // The diagonal that avoids the peak stays at 0, so the tile centre is at 0.
        expect(surfaceHeight(map, 1.5, 1.5)).toBeCloseTo(0);
        expect(surfaceHeight(map, 1.75, 1.75)).toBeCloseTo(0.5);
    });

    it('clamps points outside the map to its edge', () => {
        const map = generateIsland(16, 2);
        expect(surfaceHeight(map, -3, 5)).toBeCloseTo(surfaceHeight(map, 0, 5));
        expect(surfaceHeight(map, 20, 20)).toBeCloseTo(map.get(16, 16));
    });

    it('agrees with every triangle of the rendered mesh', () => {
        const map = generateIsland(16, 11);
        const rand = mulberry32(11);
        for (let i = 0; i < 300; i++) map.raise(Math.floor(rand() * 17), Math.floor(rand() * 17));

        const mesh = new TerrainMesh(map);
        const pos = mesh.mesh.geometry.getAttribute('position');
        const half = map.size / 2;
        // Check the centroid of each triangle: it lies strictly inside one triangle.
        for (let v = 0; v < pos.count; v += 3) {
            let x = 0, y = 0, z = 0;
            for (let k = 0; k < 3; k++) {
                x += pos.getX(v + k) / 3;
                y += pos.getY(v + k) / 3;
                z += pos.getZ(v + k) / 3;
            }
            expect(surfaceHeight(map, x + half, z + half) * HEIGHT_SCALE).toBeCloseTo(y, 5);
        }
        mesh.dispose();
    });
});
