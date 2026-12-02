import * as THREE from 'three';

/**
 * Maps a normalized value (0-1) to a color using a heat map gradient
 * Blue (cold) -> Cyan -> Green -> Yellow -> Red (hot)
 */
export function valueToColor(value: number): THREE.Color {
    // Clamp value between 0 and 1
    const v = Math.max(0, Math.min(1, value));

    let r: number, g: number, b: number;

    if (v < 0.25) {
        // Blue to Cyan
        const t = v / 0.25;
        r = 0;
        g = t;
        b = 1;
    } else if (v < 0.5) {
        // Cyan to Green
        const t = (v - 0.25) / 0.25;
        r = 0;
        g = 1;
        b = 1 - t;
    } else if (v < 0.75) {
        // Green to Yellow
        const t = (v - 0.5) / 0.25;
        r = t;
        g = 1;
        b = 0;
    } else {
        // Yellow to Red
        const t = (v - 0.75) / 0.25;
        r = 1;
        g = 1 - t;
        b = 0;
    }

    return new THREE.Color(r, g, b);
}

/**
 * Maps a byte value (0-255) to a color
 */
export function byteToColor(byte: number): THREE.Color {
    return valueToColor(byte / 255);
}

/**
 * Creates a color lookup table for fast access
 */
export function createColorLUT(size: number = 256): THREE.Color[] {
    const lut: THREE.Color[] = [];
    for (let i = 0; i < size; i++) {
        lut.push(valueToColor(i / (size - 1)));
    }
    return lut;
}
