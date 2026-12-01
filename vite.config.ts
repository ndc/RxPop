import { defineConfig } from 'vitest/config';

export default defineConfig({
    // Emit relative asset links, so the built game works from any folder
    // (e.g. example.com/games/terraform/), not only from the site root.
    base: './',
    server: {
        port: 5173,
        // Online games in development: start the game server too (npm run build:server && npm run server).
        proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true } },
    },
    build: {
        rollupOptions: {
            output: {
                // Three.js in its own file: it rarely changes, so browsers keep it
                // cached when the game code is updated.
                manualChunks: (id) => (id.includes('node_modules/three/') ? 'three' : undefined),
            },
        },
        // Three.js alone is about 500 kB minified (130 kB gzipped). It loads in the
        // background while the menu shows, so allow that one large file.
        chunkSizeWarningLimit: 600,
    },
    test: {
        environment: 'node',
        include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
        passWithNoTests: true,
    },
});
