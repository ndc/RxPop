import { defineConfig } from 'vitest/config';

export default defineConfig({
    // Emit relative asset links, so the built game works from any folder
    // (e.g. example.com/games/terraform/), not only from the site root.
    base: './',
    server: { port: 5173 },
    test: {
        environment: 'node',
        include: ['src/**/*.test.ts'],
        passWithNoTests: true,
    },
});
