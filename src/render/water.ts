import * as THREE from 'three';
import { HEIGHT_SCALE } from './terrainMesh';

/** Height of the sea surface in world units. */
export const SEA_SURFACE_Y = HEIGHT_SCALE * 0.3;

/**
 * The sea: a translucent surface just above height 0, so tiles at sea level sit
 * underwater and anything raised by one step pokes out as a beach. A sea floor
 * plane under it matches the map's seabed colour, so the map edge doesn't show.
 * Both extend well past the map so the island sits in open ocean.
 */
export function createWater(mapSize: number, seabedColour: THREE.ColorRepresentation): THREE.Group {
    const extent = mapSize * 6;
    const group = new THREE.Group();

    const floorGeometry = new THREE.PlaneGeometry(extent, extent);
    floorGeometry.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(floorGeometry, new THREE.MeshLambertMaterial({ color: seabedColour }));
    floor.position.y = -0.02; // just under the map's own seabed tiles
    group.add(floor);

    const surfaceGeometry = new THREE.PlaneGeometry(extent, extent);
    surfaceGeometry.rotateX(-Math.PI / 2);
    const surface = new THREE.Mesh(
        surfaceGeometry,
        new THREE.MeshLambertMaterial({
            color: 0x2f6fa8,
            transparent: true,
            opacity: 0.82,
            depthWrite: false,
        }),
    );
    surface.position.y = SEA_SURFACE_Y;
    surface.renderOrder = 1; // draw after the opaque terrain
    group.add(surface);

    return group;
}
