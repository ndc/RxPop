import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The player's tribe colour, used on walkers' clothes and building roofs. */
export const TRIBE_COLOUR = 0x2f5fd0;

/** One part of a model: a geometry and the solid colour to paint it. */
export type Part = [geometry: THREE.BufferGeometry, colour: THREE.ColorRepresentation];

/**
 * Merge coloured parts into one geometry with per-vertex colours, so a whole
 * model can be drawn by one (instanced) mesh with `vertexColors: true`.
 */
export function buildModel(parts: Part[]): THREE.BufferGeometry {
    const painted = parts.map(([geometry, colour]) => {
        const flat = geometry.index ? geometry.toNonIndexed() : geometry;
        const c = new THREE.Color(colour);
        const count = flat.getAttribute('position').count;
        const colours = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) c.toArray(colours, i * 3);
        flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
        // Merging needs every part to have the same attributes.
        flat.deleteAttribute('uv');
        return flat;
    });
    const merged = mergeGeometries(painted);
    if (!merged) throw new Error('failed to merge model parts');
    return merged;
}
