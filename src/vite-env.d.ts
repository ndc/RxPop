/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** Where the online game server is, set at build time (see docs/online.md). Empty: next to the page. */
    readonly VITE_GAME_SERVER?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
